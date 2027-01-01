"""
Formats the places of a job for display: consistent "City, Country" for Latin-script places,
and natural script-appropriate formatting for Arabic, Chinese, Japanese, and Korean.

What a site writes stays stored in the database; this module only tidies how places are shown.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from functools import lru_cache
from typing import Final

from src.utils.capitals import in_small_letters, is_shouted
from src.utils.countries import find_country
from src.utils.job_places import is_remote, where_is
from src.utils.places import place_key, places_named

# Script detectors.
_ARABIC: Final = re.compile(r"[\u0600-\u06FF]")
_KANA: Final = re.compile(r"[\u3040-\u30FF]")
_HANGUL: Final = re.compile(r"[\uAC00-\uD7AF]")
_HAN: Final = re.compile(r"[\u4E00-\u9FFF]")
_LATIN: Final = re.compile(r"[A-Za-zÀ-ÖØ-öø-ÿ]")

# Field labels leaked into place strings by scraped lists.
_LABEL_PREFIX: Final = re.compile(
    r"^(?:locations?|town/city|city|lieu|standort|localiza[çc][ãa]o|ubicaci[óo]n|工作地点|勤務地)"
    r"\s*[:：]\s*",
    re.IGNORECASE,
)
_SCRAPED_LIEU: Final = re.compile(
    r"\blieu\s*:\s*(.+?)(?=\s+(?:salaire|horaires|type de contrat|contrat|dur[ée]e)\s*:|$)",
    re.IGNORECASE,
)
_JUNK_PLACE: Final = re.compile(
    r"^(?:page\s+\d+(?:\s*(?:of|sur|de|/)\s*\d+)?|n/?a|none|tbd|blank|-+)$",
    re.IGNORECASE,
)
# Separators between multiple places inside one raw string.
_HARD_SPLIT: Final = re.compile(r"\s*[;؛|•\n]\s*")
_MIDDOT_SPLIT: Final = re.compile(r"(?<![省市区县州都府道])\s*·\s*")
_OR_SPLIT: Final = re.compile(r"\s+(?:or|ou|oder)\s+", re.IGNORECASE)
_SLASH_SPLIT: Final = re.compile(r"\s*/\s*")
# Tied French leading articles: "Le-Plessis-Robinson" -> "Le Plessis-Robinson".
_TIED_ARTICLE: Final = re.compile(r"(?<!\w)(L(?:a|e|es))-(?=[A-ZÀ-Ý])")
# Department / postal / arrondissement codes and noise inside Latin places.
_DEPT_PARENS: Final = re.compile(r"\s*\(\s*(?:[0-9]{2,5}|[A-Z]{2,3}|\d+\s+[^()]+)\s*\)")
_POSTAL_CODE: Final = re.compile(r"(?<!\w)(?:cedex\s+)?\d{4,6}(?!\w)", re.IGNORECASE)
_ARRONDISSEMENT: Final = re.compile(
    r"\s+(?:0?[1-9]|1\d|20)(?:e|er|[èe]me)?(?:\s+arr(?:ondissement)?\.?)?(?=$|,)",
    re.IGNORECASE,
)
_ISO_PREFIX: Final = re.compile(r"^([A-Z]{2,3})[-_]([A-Z]{2})[-_]\s*(.+)$")
_ISO3_LEAD: Final = re.compile(r"^([A-Z]{3})\s+([A-ZÀ-Ý][a-zà-ÿ].+)$")
_TRAILING_ISO: Final = re.compile(r"^(.+?)\s+([A-Z]{2,3})$")
_TRAILING_OTHERS_JP: Final = re.compile(r"\s*他\(\d+\)\s*$")
_REMOTE_WORDS: Final = re.compile(
    r"^(?:(?:fully|100%)\s+)?remote(?:[\s-]+(?:friendly|first|only))?$|^t[ée]l[ée]travail$"
    r"|^remoto$|^hybrid$|^on-?site$|^anywhere(?:\s+in\b.*)?$",
    re.IGNORECASE,
)
_LOW_PARTICLES: Final = frozenset(
    {"d", "de", "des", "du", "en", "et", "l", "la", "le", "les", "lès", "sous", "sur", "au", "aux"}
)
_SMALL_UPPER: Final = re.compile(r"(?<=-)(D|L|De|Du|Des|La|Le|Les|En|Sur|Sous|Aux?)(?=-)")
_COMMA_NOSPACE: Final = re.compile(r",(?=\S)")
_WIDE_REGIONS: Final = frozenset({"europe", "emea", "apac", "latam", "worldwide", "global"})
_PRESERVE_CAPS: Final = frozenset({"SF", "NYC", "DC", "LA", "UK", "US", "UAE", "USA"})
_MIN_TOWN_PEOPLE: Final = 15

# Native country names for Arabic, Chinese, Japanese, and Korean display.
_ARABIC_COUNTRIES: Final[dict[str, str]] = {
    "AE": "الإمارات العربية المتحدة",
    "BH": "البحرين",
    "DJ": "جيبوتي",
    "DZ": "الجزائر",
    "EG": "مصر",
    "IQ": "العراق",
    "JO": "الأردن",
    "KM": "جزر القمر",
    "KW": "الكويت",
    "LB": "لبنان",
    "LY": "ليبيا",
    "MA": "المغرب",
    "MR": "موريتانيا",
    "OM": "عُمان",
    "PS": "فلسطين",
    "QA": "قطر",
    "SA": "المملكة العربية السعودية",
    "SD": "السودان",
    "SO": "الصومال",
    "SY": "سوريا",
    "TN": "تونس",
    "YE": "اليمن",
}
_CHINESE_COUNTRIES: Final[dict[str, str]] = {
    "CN": "中国",
    "HK": "香港",
    "MO": "澳门",
    "SG": "新加坡",
    "TW": "台湾",
}
_JAPANESE_COUNTRIES: Final[dict[str, str]] = {"JP": "日本"}
_KOREAN_COUNTRIES: Final[dict[str, str]] = {"KR": "대한민국"}
# City-states and territories whose name equals the country name.
_SELF_NAMED_COUNTRIES: Final = frozenset({"SG", "MC", "LU", "HK", "MO", "GI", "SM", "VA"})


def _country_code(country_english: str) -> str:
    return find_country(country_english) or ""


def _is_country_token(token: str, country_code: str) -> bool:
    """Whether `token` names a country (specifically `country_code` when given)."""
    found = places_named(token)
    if not found:
        return False
    return any(
        place.kind == "country" and (not country_code or place.country == country_code)
        for place in found
    )


def _is_region_token(token: str, country_code: str, region_english: str) -> bool:
    """Whether `token` names the resolved region (or a state/province of that country)."""
    if region_english and place_key(token) == place_key(region_english):
        return True
    found = places_named(token)
    in_country = any(
        place.kind in {"region", "province"} and (not country_code or place.country == country_code)
        for place in found
    )
    large_town = any(place.kind == "town" and place.people >= 100 for place in found)
    return bool(found and in_country and not large_town)


def _is_known_town(token: str, country_code: str) -> bool:
    """Whether `token` names a known town (in `country_code` when given)."""
    return any(
        all((
            place.kind == "town",
            place.people >= _MIN_TOWN_PEOPLE,
            not country_code or place.country == country_code,
        ))
        for place in places_named(token)
    )


def _tidy_latin_part(text: str) -> str:
    """Fix casing, tied articles, and punctuation on one Latin-script place name."""
    cleaned = _TIED_ARTICLE.sub(r"\1 ", " ".join(text.split())).strip(" ,;:-–—")
    if not cleaned:
        return ""
    if is_shouted(cleaned, least=4) or (cleaned.islower() and any(ch.isalpha() for ch in cleaned)):
        cleaned = in_small_letters(cleaned, known=_PRESERVE_CAPS)
    cleaned = _SMALL_UPPER.sub(lambda m: m.group(0).lower(), cleaned)
    if cleaned[:1].islower():
        cleaned = cleaned[0].upper() + cleaned[1:]
    parts = cleaned.split("-")
    if len(parts) > 1:
        fixed = [parts[0]]
        for seg in parts[1:]:
            if seg.lower() in _LOW_PARTICLES:
                fixed.append(seg.lower())
            elif seg[:1].islower():
                fixed.append(seg[0].upper() + seg[1:])
            else:
                fixed.append(seg)
        cleaned = "-".join(fixed)
    return cleaned


def _strip_preamble(text: str) -> str:
    """Drop leaked labels or descriptive preambles before a colon-separated place list."""
    if len(text) > 100 and (lieu := _SCRAPED_LIEU.search(text)):
        text = lieu.group(1).strip()
    text = _LABEL_PREFIX.sub("", text).strip()
    if ":" in text and not text.startswith("http"):
        before, _, after = text.rpartition(":")
        tail = after.strip()
        head = before.strip()
        if tail and where_is([tail]) and (not where_is([head]) or _is_country_token(head, "")):
            text = tail
    return text


def _split_candidates(raw: str) -> list[str]:
    """Split one raw place string into individual location candidates."""
    text = _strip_preamble(" ".join(raw.split()))
    if not text or _JUNK_PLACE.fullmatch(text):
        return []
    chunks: list[str] = []
    for piece in _HARD_SPLIT.split(text):
        for part in _MIDDOT_SPLIT.split(piece):
            chunks.extend(_split_soft(part.strip()))
    return [chunk for chunk in chunks if chunk and not _JUNK_PLACE.fullmatch(chunk)]


def _split_soft(text: str) -> list[str]:
    """Split on `/`, `or`, or CJK enumeration comma when each side is a distinct place."""
    if not text:
        return []
    if _HAN.search(text) and "、" in text:
        parts = [p.strip() for p in text.split("、") if p.strip()]
        if len(parts) > 1:
            return parts
    if _KANA.search(text) and "・" in text and "（" not in text:
        parts = [p.strip() for p in text.split("・") if p.strip()]
        if len(parts) > 1:
            return parts
    if " / " in text or ("/" in text and not re.search(r"/[A-Z]{2}$", text)):
        sides = [s.strip() for s in _SLASH_SPLIT.split(text) if s.strip()]
        if len(sides) > 1 and all(where_is([s]) or is_remote([s]) for s in sides):
            return sides
    if _OR_SPLIT.search(text) and not places_named(text):
        sides = [s.strip() for s in _OR_SPLIT.split(text) if s.strip()]
        if len(sides) > 1 and all(where_is([s]) or is_remote([s]) for s in sides):
            return sides
    return [text]


def _format_arabic(text: str) -> tuple[str, ...]:
    """Format an Arabic-script location as '<city>، <country>' using Arabic punctuation."""
    where = where_is([text])
    code = _country_code(where[0].country) if where else ""
    parts = [p.strip(" ,،()[]") for p in re.split(r"[,،]", text) if p.strip(" ,،()[]")]
    country_ar = _ARABIC_COUNTRIES.get(code, "")
    kept: list[str] = []
    for part in parts:
        if _is_country_token(part, code):
            continue
        if part not in kept:
            kept.append(part)
    city = "، ".join(kept)
    if city and country_ar:
        return (f"{city}، {country_ar}",)
    if city and where:
        return (f"{city}، {where[0].country}",)
    return (city or country_ar or text.replace(",", "، "),)


def _format_chinese(text: str) -> tuple[str, ...]:
    """Format a Chinese-script location big-to-small without middle dots: '中国，陕西省西安市'."""
    where = where_is([text])
    code = _country_code(where[0].country) if where else ""
    parts = [p.strip(" ,，()（）") for p in re.split(r"[,，]", text) if p.strip(" ,，()（）")]
    han_parts: list[str] = []
    for part in parts:
        if not _HAN.search(part):
            continue
        compact = re.sub(r"\s*·\s*", "", part)
        if _is_country_token(compact, code):
            continue
        if compact not in han_parts:
            han_parts.append(compact)
    country_zh = _CHINESE_COUNTRIES.get(code, "")
    body = "".join(han_parts)
    if body and country_zh and code not in _SELF_NAMED_COUNTRIES:
        return (f"{country_zh}，{body}",)
    return (body or country_zh or text,)


def _format_japanese(text: str) -> tuple[str, ...]:
    """Format a Japanese-script location, avoiding bilingual duplicates."""
    cleaned = _TRAILING_OTHERS_JP.sub("", text).replace("－", "-").strip()
    parts = [p.strip() for p in re.split(r"[,、]", cleaned) if p.strip()]
    latin_parts = [
        p for p in parts if _LATIN.search(p) and not _KANA.search(p) and not _HAN.search(p)
    ]
    if latin_parts and where_is(latin_parts):
        return _format_latin(", ".join(latin_parts))
    where = where_is([cleaned])
    code = _country_code(where[0].country) if where else ""
    country_jp = _JAPANESE_COUNTRIES.get(code, "")
    jp_parts = [p for p in parts if not _is_country_token(p, code)]
    body = "".join(jp_parts) if jp_parts else cleaned
    if country_jp and body and not body.startswith(country_jp):
        return (f"{country_jp}、{body}",)
    return (body or country_jp or cleaned,)


def _format_korean(text: str) -> tuple[str, ...]:
    """Format a Korean-script location big-to-small: '대한민국 서울특별시 강남구'."""
    where = where_is([text])
    code = _country_code(where[0].country) if where else ""
    country_ko = _KOREAN_COUNTRIES.get(code, "")
    parts = [p.strip() for p in re.split(r"[,،]", text) if p.strip()]
    kept = [p for p in parts if not _is_country_token(p, code)]
    body = " ".join(dict.fromkeys(kept))
    if country_ko and body and not body.startswith(country_ko):
        return (f"{country_ko} {body}",)
    return (body or country_ko or text,)


def _extract_latin_tokens(text: str) -> tuple[list[str], bool]:
    """
    Break a Latin place string into clean atomic tokens, plus whether commas originally
    separated multiple chunks (as in 'Paris, Lyon, France').
    """
    normalized = _COMMA_NOSPACE.sub(", ", text)
    if match := _ISO_PREFIX.match(normalized):
        normalized = f"{match.group(3)}, {match.group(2)}, {match.group(1)}"
    elif (match := _ISO3_LEAD.match(normalized)) and _is_country_token(match.group(1), ""):
        normalized = f"{match.group(2)}, {match.group(1)}"
    comma_chunks = normalized.split(",")
    raw_tokens: list[str] = []
    for chunk in comma_chunks:
        cleaned = _ARRONDISSEMENT.sub("", _POSTAL_CODE.sub("", _DEPT_PARENS.sub("", chunk)))
        cleaned = " ".join(cleaned.split()).strip(" -–—.")
        if not cleaned:
            continue
        if " - " in cleaned:
            raw_tokens.extend(part.strip() for part in cleaned.split(" - ") if part.strip())
        else:
            raw_tokens.append(cleaned)
    tokens: list[str] = []
    for token in raw_tokens:
        if (tail := _TRAILING_ISO.match(token)) and _is_country_token(tail.group(2), ""):
            tokens.extend([tail.group(1).strip(), tail.group(2)])
        else:
            tokens.append(token)
    return [t for t in tokens if t], len(comma_chunks) > 1


def _classify_latin(
    tokens: list[str], code: str, region: str
) -> tuple[list[str], str, bool]:
    """Classify Latin tokens into (cities, region_fallback, is_remote_only)."""
    cities: list[str] = []
    region_found = ""
    remote_flag = False
    for token in tokens:
        if _REMOTE_WORDS.fullmatch(token):
            remote_flag = True
            continue
        if _is_country_token(token, code):
            continue
        if _is_region_token(token, code, region):
            region_found = region_found or region or _tidy_latin_part(token)
            continue
        cleaned = _tidy_latin_part(token)
        if cleaned and place_key(cleaned) not in {place_key(c) for c in cities}:
            cities.append(cleaned)
    return cities, region_found, remote_flag


def _format_latin_with_country(
    cities: list[str], region_found: str, remote_flag: bool, *, country: str, code: str,
    had_commas: bool,
) -> tuple[str, ...]:
    """Format resolved Latin tokens as 'City, Country' (splitting multi-city comma lists)."""
    if cities:
        # Keep multiple cities only when comma-separated and each is a known town
        # (so "Toulouse - la Barigoude, France" keeps "Toulouse, France").
        chosen = (
            cities
            if had_commas and len(cities) > 1 and sum(_is_known_town(c, code) for c in cities) >= 2
            else [cities[0]]
        )
        return tuple(
            country if code in _SELF_NAMED_COUNTRIES and place_key(c) == place_key(country)
            else f"{c}, {country}"
            for c in chosen
        )
    if remote_flag:
        return (f"Remote, {country}",)
    if region_found and place_key(region_found) != place_key(country):
        return (f"{region_found}, {country}",)
    return (country,)


def _format_latin(text: str) -> tuple[str, ...]:
    """Format a Latin-script location uniformly as 'City, Country'."""
    tokens, had_commas = _extract_latin_tokens(text)
    if not tokens:
        return ()
    where = where_is([text]) or where_is([", ".join(tokens)])
    country = where[0].country if where else ""
    region = where[0].region if where else ""
    code = _country_code(country) if country else ""
    cities, region_found, remote_flag = _classify_latin(tokens, code, region)
    if country:
        return _format_latin_with_country(
            cities, region_found, remote_flag,
            country=country, code=code, had_commas=had_commas,
        )
    deduped = list(dict.fromkeys(_tidy_latin_part(t) for t in tokens if _tidy_latin_part(t)))
    if remote_flag and len(deduped) == 2 and deduped[1].lower() in _WIDE_REGIONS:
        return (f"Remote, {deduped[1]}",)
    return (", ".join(deduped),) if deduped else ()


@lru_cache(maxsize=20_000)
def _format_one(candidate: str) -> tuple[str, ...]:
    """Format a single cleaned location candidate according to its script."""
    if _ARABIC.search(candidate):
        return _format_arabic(candidate)
    if _KANA.search(candidate):
        return _format_japanese(candidate)
    if _HANGUL.search(candidate):
        return _format_korean(candidate)
    if _HAN.search(candidate):
        where = where_is([candidate])
        if where and where[0].country == "Japan":
            return _format_japanese(candidate)
        return _format_chinese(candidate)
    return _format_latin(candidate)


def _is_bare_country(item: str) -> bool:
    return not any(sep in item for sep in (",", "،", "，", "、"))


def shown_places(places: Iterable[str]) -> tuple[str, ...]:
    """
    Clean, deduplicated places for display, formatted uniformly as 'City, Country'
    (and script-appropriate equivalents for Arabic, Chinese, Japanese, and Korean).
    Bare country entries are omitted when a more specific city in that country is present.
    """
    formatted: list[str] = []
    seen: set[str] = set()
    for raw in places:
        for candidate in _split_candidates(raw):
            for one in _format_one(candidate):
                key = place_key(one)
                if one and key not in seen:
                    seen.add(key)
                    formatted.append(one)
    specific_countries = {
        where[0].country
        for item in formatted
        if not _is_bare_country(item) and (where := where_is([item]))
    }
    return tuple(
        item
        for item in formatted
        if not (_is_bare_country(item) and item in specific_countries)
    )


def format_place_line(places: Iterable[str]) -> str:
    """Format a job's places as one single display line separated by ' · '."""
    return " · ".join(shown_places(places))
