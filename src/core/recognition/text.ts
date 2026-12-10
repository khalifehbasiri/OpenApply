/** Lowercase words only: "First Name *" -> "first name". */
export const normalize = (t: string | undefined | null) =>
  (t ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\((required|optional)\)|\brequired\b/g, ' ')
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim();

/** Attribute names to words: "applicant_firstName2" -> "applicant first name". */
export const humanize = (t: string) =>
  normalize(
    t
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[_\-.[\]]+/g, ' ')
      .replace(/\d+/g, ' '),
  );

/** Words without plural or possessive endings: "Bachelors", "Bachelor's" and "Bachelor" all become "bachelor". */
export const stem = (t: string) =>
  normalize(t)
    .split(' ')
    .filter((w) => w !== 's')
    .map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .join(' ');

/** Whole-phrase containment: "java" is not in "javascript". */
export const hasPhrase = (text: string, phrase: string) => !!phrase && ` ${text} `.includes(` ${phrase} `);

const QUESTION = /^(why|what|how|describe|tell|explain|please (describe|explain|share|tell)|share|in your own words|give an example)\b/;

export const looksLikeQuestion = (label: string) => {
  const n = normalize(label);
  return label.trim().endsWith('?') || QUESTION.test(n);
};
