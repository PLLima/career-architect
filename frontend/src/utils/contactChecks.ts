/**
 * Checks for what people reach the candidate by: the email address, the phone number, and
 * the links of the profile and of its entries. The service checks the same when it saves
 * (`src/utils/contact_checks.py`); `tests/contact_examples.json` keeps both alike.
 */
import { parsePhoneNumberFromString } from 'libphonenumber-js/max';

/** A value as it is stored, or what to enter instead. */
export type Checked = { value: string; error?: undefined } | { value?: undefined; error: string };
export type Check = (raw: string) => Checked;

const MAX_LINK_CHARS = 512;
const MAX_EMAIL_CHARS = 254;

const EMAIL_HINT = 'Enter a complete email address, such as name@example.com.';
const LINK_HINT = 'Enter a complete web address, such as https://example.com.';
const PICTURE_HINT =
  'Enter the full web address of the picture, such as https://example.com/photo.jpg.';
const LINKEDIN_HINT =
  'Enter the link to your LinkedIn profile, such as linkedin.com/in/ada-lovelace.';
const GITHUB_HINT = 'Enter the link to your GitHub profile, such as github.com/ada-lovelace.';

// Letters and digits of any script, with hyphens inside.
const LABEL = String.raw`[\p{L}\p{N}](?:[\p{L}\p{N}\-]{0,61}[\p{L}\p{N}])?`;
// A name with a real-looking ending: "www.example", "localhost" and "10.0.0.1" have none.
const HOST = String.raw`(?!www\.[^.]+(?:[:\/?#]|$))(?:${LABEL}\.)+(?:xn--[a-z0-9\-]+|\p{L}{2,63})`;
const LINK_RE = new RegExp(
  String.raw`^(?:(https?):\/\/)?(${HOST}(?::\d{1,5})?(?:[\/?#][^\s"<>\\^\x60{|}]*)?)$`,
  'iu',
);
const PAGE_RE = /^https?:\/\/[^/]+\/[^/]/i;
const EMAIL_NAME = String.raw`[\p{L}\p{N}_!#$%&'*+\/=?~\-]+`;
const EMAIL_RE = new RegExp(String.raw`^${EMAIL_NAME}(?:\.${EMAIL_NAME})*@${HOST}$`, 'iu');
const LINKEDIN_RE =
  /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)?linkedin\.com\/in\/([^\s"<>\\^`{|}/?#]+)(?:[/?#]\S*)?$/i;
// A profile, not a repository, and never only a name: any word looks like one.
const GITHUB_RE =
  /^(?:https?:\/\/)?(?:www\.)?github\.com\/([a-z0-9][a-z0-9-]{0,38})\/?(?:[?#]\S*)?$/i;

/** A check that takes an empty field as it is. */
const optional =
  (hint: string, maxChars: number, stored: (text: string) => string | null | undefined): Check =>
  (raw) => {
    const text = raw.trim();
    const value = text.length <= maxChars ? stored(text) : null;
    return !text ? { value: '' } : value ? { value } : { error: hint };
  };

const required =
  (what: string, check: Check): Check =>
  (raw) =>
    raw.trim() ? check(raw) : { error: `Enter ${what}.` };

const withScheme = (link: string): string | null => {
  const match = LINK_RE.exec(link);
  return match && `${(match[1] ?? 'https').toLowerCase()}://${match[2]}`;
};

export const tooLong = (max: number): string => `Use at most ${max} characters.`;

/** One line of text that is needed: `what` is what to enter, e.g. "your name". */
export const checkRequired = (what: string, max: number): Check =>
  required(what, (raw) => {
    const value = raw.trim().replace(/[ \t]+/g, ' ');
    return value.length > max ? { error: tooLong(max) } : { value };
  });

/** One line of text that can be left empty. */
export const checkOptional =
  (max: number): Check =>
  (raw) =>
    raw.trim() ? checkRequired('', max)(raw) : { value: '' };

export const checkName = checkRequired('your name', 200);

/** An email address, as typed; a profile needs one. */
export const checkEmail = required(
  'your email address',
  optional(EMAIL_HINT, MAX_EMAIL_CHARS, (text) => (EMAIL_RE.test(text) ? text : null)),
);

/** A web address with its `https://`, which the website needs to open it. */
export const checkLink = optional(LINK_HINT, MAX_LINK_CHARS, withScheme);

/** The web address of the profile picture, and not just the name of its file. */
export const checkPictureLink = optional(PICTURE_HINT, MAX_LINK_CHARS, (text) => {
  const link = withScheme(text);
  return link && PAGE_RE.test(link) ? link : null;
});

/** The candidate's website, without `https://`, as documents print it. */
export const checkWebsite = optional(LINK_HINT, MAX_LINK_CHARS, (text) =>
  withScheme(text)?.replace(/^https:\/\//, ''),
);

/** A LinkedIn profile, always as `linkedin.com/in/…`: the website adds the `https://`. */
export const checkLinkedIn = optional(LINKEDIN_HINT, MAX_LINK_CHARS, (text) => {
  const name = LINKEDIN_RE.exec(text)?.[1];
  return name && `linkedin.com/in/${name}`;
});

/** A GitHub profile, always as `github.com/…`: the website adds the `https://`. */
export const checkGitHub = optional(GITHUB_HINT, MAX_LINK_CHARS, (text) => {
  const name = GITHUB_RE.exec(text)?.[1];
  return name && `github.com/${name}`;
});

/** A phone number in its international form, with as many digits as its country uses. */
export const checkPhone: Check = (raw) => {
  const text = raw.trim();
  if (!text) {
    return { value: '' };
  }
  if (!text.startsWith('+')) {
    return { error: 'Choose the country of the phone number.' };
  }
  const phone = parsePhoneNumberFromString(text, { extract: false });
  return phone?.isValid()
    ? { value: phone.formatInternational() }
    : { error: 'This number does not exist in the chosen country. Check its digits.' };
};
