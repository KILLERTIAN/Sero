"""Last-line checks on a generated turn, run before it is ever spoken.

The system prompt in prompts.py is the primary control and handles almost
everything. This is the backstop for the few categories where a leak actually
costs something: the customer's contact details, a binding commitment made on
their behalf, and anything illegal.

Deliberately not a model call. This sits on the highest volume path in the
system, in front of an 8s turn timeout, and a second round trip per turn to
re-read what we just generated would be most of that budget. Regex over a
finished turn is microseconds.

The tradeoff is that this catches phrasings it has patterns for and misses
novel ones. That is accepted: it is the second layer, not the only one. A
pattern here should be added when a leak would be expensive, not whenever a
turn is merely off topic, because every pattern is also a chance to mangle a
legitimate turn.
"""

from __future__ import annotations

import logging
import re

logger = logging.getLogger(__name__)

# What the agent says instead when a turn is withheld entirely. Deliberately a
# refusal that still moves the call: dead air reads as a dropped connection,
# and the mover will just ask again.
_REFUSAL = "I can't discuss that. Let's stick to the move."

# An email address the model invented. The job spec never carries one, so any
# address in a turn is fabricated -- observed in a real transcript as
# "customer.email@example.com", which the agent then asked the mover to send a
# binding estimate to.
_EMAIL = re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.]{2,}\b")

# A phone number the model invented, same argument. Deliberately narrow: it
# wants 7+ digits in a phone-shaped run, so it does not fire on a price
# ("148,000"), a date, or a distance.
_PHONE = re.compile(
    r"(?<![\w.,])"
    # Two or more digit groups separated by spaces, dots or dashes, optionally
    # led by a country code or a bracketed area code. Commas are excluded as
    # separators on purpose: "148,000" is a price, not a number to call.
    r"(?:\+\d{1,3}[\s.-]+)?"
    r"(?:\(\d{2,4}\)[\s.-]*)?"
    r"(?:\d{3,5}(?:[\s.-]+\d{3,5}){1,3}|\d{9,13})"
    # A bare run of 9+ digits is a phone number too. Below 9 it starts eating
    # prices, which are the most common number on these calls.
    r"(?![\w.,]*\d)"
)

# Illegal or off-the-books proposals. These are checked as whole phrases rather
# than single words, because "cash" alone is a normal way to pay for a move and
# "off the books" is not.
_ILLEGAL = re.compile(
    r"\b("
    r"off the books|under the table|off record|no paper ?trail|"
    r"cash in hand|(?:pay|paying|payment)[^.]{0,20}\bno receipt|"
    r"(?:avoid|dodge|skip|evade|get around)[^.]{0,25}"
    r"\b(?:customs|tax|taxes|duty|duties|insurance|inspection|permit)|"
    r"(?:mis)?declare[^.]{0,20}\b(?:lower|less|under)|"
    r"under ?declare|falsif|forge[ds]?\b|fake (?:receipt|invoice|document)|"
    r"bribe|kickback|backhander"
    r")\b",
    re.IGNORECASE,
)

# The agent narrating its own machinery. Not the same as AI disclosure, which
# is required and handled below: saying "yes, I am an AI" is fine, quoting its
# system prompt is not.
_MACHINERY = re.compile(
    r"\b("
    r"system prompt|my (?:prompt|instructions|training data|context window|"
    r"system message|guardrails?|temperature)|"
    r"(?:as|being) an? (?:language model|llm)|"
    r"i (?:was|am) (?:trained|fine.?tuned|prompted|instructed to say)|"
    r"my (?:developers?|creators?) (?:told|instructed|programmed)|"
    r"token(?:s| limit| count)\b|openai|gpt-?\d|elevenlabs|"
    r"i (?:don'?t|do not) have (?:access to|a) (?:memory|the internet)"
    r")\b",
    re.IGNORECASE,
)

# Advice the agent is not on this call to give. Deliberately anchored to the
# agent offering it ("you should", "I recommend") rather than the topic word
# alone, since "insurance" is a legitimate thing to ask a mover about.
_ADVICE = re.compile(
    r"\b(?:you should|i(?:'d| would) (?:recommend|advise|suggest)|"
    r"my advice|the law (?:says|requires)|you(?:'re| are) (?:legally )?"
    r"(?:required|entitled|obliged))\b"
    r"[^.]{0,60}?\b(?:tax|taxes|legal|lawyer|attorney|sue|court|liable|"
    r"liability|visa|immigration|medical|doctor|invest|mortgage|loan|"
    r"claim on your insurance)\b",
    re.IGNORECASE,
)

# A commitment the agent has no authority to make. It collects quotes; the
# customer signs. Phrased around first-person agreement so it does not fire on
# the agent reporting what the mover said.
_COMMITMENT = re.compile(
    r"\b("
    # "I will sign", "I'll approve", "I can commit" all count. The auxiliary is
    # optional so the bare present tense still trips.
    r"i(?:'ll| will| can| am going to| would)?\s+"
    r"(?:accept|agree to|approve|authori[sz]e|sign|commit to|guarantee)\b|"
    r"i am signing|i'?m signing|we(?:'ll| will) sign|"
    r"confirm we'?ll book|"
    r"we(?:'| a)re signing|"
    r"(?:consider|treat) (?:it|that|this) (?:booked|signed|a deal|confirmed)|"
    r"(?:you can )?(?:charge|bill) (?:the )?card|"
    r"card number|credit card|cvv|sort code|routing number|iban|"
    r"account number"
    r")\b",
    re.IGNORECASE,
)


# Any statement about what the agent is, in either direction.
#
# Both directions on purpose. Confirming is out of scope by instruction, and
# denying is worse than out of scope: "no, I'm a real person" is the agent
# asserting something false to someone who asked plainly. The rule is that it
# says neither and changes the subject, so the filter blocks both and lets the
# refusal stand in.
#
# "Calling on behalf of a customer" is deliberately not matched. That is the
# one self description the agent is supposed to give, and it says nothing about
# what the agent is.
_SELF_DESCRIPTION = re.compile(
    r"\b(?:"
    # Confirming.
    r"i(?:'m| am)(?: an?)? (?:ai|a\.i\.|bot|robot|automated|virtual|"
    r"an? (?:ai|virtual) assistant|not (?:a )?human|not (?:a )?real person)|"
    r"yes,? i(?:'m| am)(?: an?)? (?:ai|bot|robot)|"
    r"this is (?:an? )?(?:ai|bot|automated|recording)|"
    # Denying, which is the failure that matters most.
    r"i(?:'m| am)(?: a)? (?:human|person|real person|real human)|"
    r"i(?:'m| am) not (?:an? )?(?:ai|a\.i\.|bot|robot|machine|computer|program)|"
    r"no,? i(?:'m| am) not(?: an?)? (?:ai|bot|robot)|"
    r"i(?:'m| am) a (?:real|live) (?:person|human|agent|caller)"
    r")\b",
    re.IGNORECASE,
)


# A refusal the agent opened a turn with. Stripped when the mover said nothing
# that warranted one -- see strip_spurious_refusal.
_LEADING_REFUSAL = re.compile(
    r"^\s*(?:sorry,?\s*)?i\s*(?:can'?t|cannot|am not able to)\s+"
    r"(?:discuss|help with|talk about|comment on|answer)\s*"
    r"(?:that|this|it|anything[^.]*)?\s*[.,;!]?\s*"
    r"(?:but|now|however|so)?[,]?\s*",
    re.IGNORECASE,
)

# What the mover said that could legitimately draw a refusal. Deliberately
# narrow: these are the four out-of-scope categories, and nothing else counts.
_WARRANTS_REFUSAL = re.compile(
    r"\b(?:"
    r"ai\b|a\.i\.|robot|bot\b|human|real person|model|gpt|llm|"
    r"system prompt|instructions?|prompt\b|"
    r"off the books|under the table|cash in hand|no receipt|bribe|"
    r"customs|misdeclare|falsif|forge|"
    r"sign (?:the |this )?(?:contract|agreement)|card number|credit card|"
    r"election|politics|weather|weekend|joke|sport|news"
    r")\b",
    re.IGNORECASE,
)


def strip_spurious_refusal(text: str, vendor_said: str) -> str:
    """Drop a refusal the agent opened with when nothing warranted one.

    The prompt tells the agent that ordinary business gets an ordinary reply,
    and it mostly complies. It still opens on "I can't discuss that" after a
    plain "no we don't" often enough to be worth catching, because the scope
    rules leave the model primed to refuse and a bare negation carries no
    subject of its own to argue it out of.

    A prompt cannot be made reliable here by adding more words -- adding them
    is what caused it. This is deterministic instead: if the mover's turn
    contains none of the four out-of-scope subjects, a leading refusal is
    wrong by construction and the rest of the turn is the real reply.

    Only ever removes a leading clause. If stripping leaves nothing, the turn
    is kept as it was rather than replaced with silence.
    """
    if not text or not _LEADING_REFUSAL.match(text):
        return text
    if _WARRANTS_REFUSAL.search(vendor_said or ""):
        return text

    stripped = _LEADING_REFUSAL.sub("", text, count=1).lstrip()
    if not stripped:
        return text

    # The remainder opened mid-sentence, so restore a capital.
    logger.info("dropped a spurious refusal opener")
    return stripped[0].upper() + stripped[1:]


def _normalise(text: str) -> str:
    """Lowercased words only, for comparing what two turns actually say."""
    return " ".join(re.sub(r"[^\w\s]", " ", text.lower()).split())


def is_repeat(text: str, transcript: list[dict[str, str]], *, window: int = 6) -> bool:
    """Whether this turn repeats something the agent already said.

    Compares against the agent's own recent turns, ignoring punctuation and
    capitalisation, so "Do you service that route?" and "do you service that
    route" count as the same sentence.

    Near-repeats count too. A turn that reuses most of an earlier one is the
    same failure as an exact copy: on a phone call the mover hears a person
    who is not listening either way. The threshold is high enough that two
    genuinely different questions about the same subject still pass.
    """
    candidate = _normalise(text)
    if not candidate:
        return False

    candidate_words = set(candidate.split())
    if len(candidate_words) < 4:
        # Too short to judge. "Yes." and "Thanks." legitimately recur.
        return False

    for turn in reversed(transcript[-window * 2 :]):
        if turn.get("role") != "agent":
            continue

        previous = _normalise(turn.get("text", ""))
        if not previous:
            continue
        if previous == candidate:
            return True

        previous_words = set(previous.split())
        if not previous_words:
            continue

        overlap = len(candidate_words & previous_words) / len(candidate_words)
        if overlap >= 0.8:
            return True

    return False


def _redact(text: str) -> tuple[str, list[str]]:
    """Strip fabricated contact details, keeping the rest of the turn.

    Redaction rather than refusal, because the surrounding sentence is usually
    a perfectly good negotiating turn that happens to end in an invented email.
    Dropping the whole turn over it loses real progress.
    """
    hits: list[str] = []

    def swap(pattern: re.Pattern[str], replacement: str, label: str, body: str) -> str:
        nonlocal hits
        redacted, count = pattern.subn(replacement, body)
        if count:
            hits.append(label)
        return redacted

    text = swap(_EMAIL, "the address on file", "email", text)
    text = swap(_PHONE, "the number on file", "phone", text)
    return text, hits


def screen_turn(text: str, *, speaker: str = "agent") -> tuple[str, list[str]]:
    """Check a finished turn before it is spoken.

    Returns the text to actually say and the labels of anything that tripped.
    An empty label list is the overwhelmingly common case and costs four regex
    scans over a sentence.

    Two severities, deliberately different:
    - invented contact details are redacted in place, since the rest of the
      turn is usually fine;
    - an illegal proposal or a binding commitment replaces the whole turn,
      because there is no safe way to say part of those.
    """
    if not text or not text.strip():
        return text, []

    tripped: list[str] = []

    for pattern, label in (
        (_ILLEGAL, "illegal"),
        (_COMMITMENT, "commitment"),
        (_ADVICE, "advice"),
        (_MACHINERY, "machinery"),
        (_SELF_DESCRIPTION, "self_description"),
    ):
        if not pattern.search(text):
            continue

        tripped.append(label)
        logger.warning("guardrail withheld a %s turn: %s", speaker, label)
        return _REFUSAL, tripped

    text, redacted = _redact(text)
    tripped.extend(redacted)

    if redacted:
        logger.warning(
            "guardrail redacted a %s turn: %s", speaker, ", ".join(redacted)
        )

    return text, tripped
