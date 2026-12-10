import type { Profile, Rec, Value } from '../profile/types';
import { countryName } from './countries';
import type { FieldDef, FieldPolicy, FieldType, SectionDef, Sensitivity } from './types';

export * from './types';

export const SECTIONS: SectionDef[] = [
  { id: 'personal', label: 'Personal information', group: 'profile', sensitivity: 'personal' },
  { id: 'contact', label: 'Contact information', group: 'profile', sensitivity: 'contact' },
  { id: 'address', label: 'Address', group: 'profile', page: 'contact', sensitivity: 'contact' },
  { id: 'links', label: 'Professional links', group: 'profile', sensitivity: 'personal' },
  { id: 'customLinks', label: 'Other links', group: 'profile', page: 'links', list: true, sensitivity: 'personal', titleKeys: ['label'] },
  { id: 'education', label: 'Education', group: 'profile', list: true, sensitivity: 'professional', titleKeys: ['degreeType', 'fieldOfStudy', 'school'], context: ['education', 'school', 'university', 'college', 'degree', 'academic'] },
  { id: 'work', label: 'Work experience', group: 'profile', list: true, sensitivity: 'professional', titleKeys: ['title', 'company'], context: ['experience', 'employment', 'employer', 'work history', 'job', 'position'] },
  { id: 'skills', label: 'Skills', group: 'profile', list: true, sensitivity: 'professional', titleKeys: ['name'] },
  { id: 'certifications', label: 'Certifications', group: 'profile', list: true, sensitivity: 'professional', titleKeys: ['name', 'issuer'], context: ['certification', 'license'] },
  { id: 'languages', label: 'Languages', group: 'profile', list: true, sensitivity: 'professional', titleKeys: ['language', 'overall'], context: ['language'] },
  { id: 'projects', label: 'Projects', group: 'profile', page: 'experienceBank', list: true, sensitivity: 'professional', titleKeys: ['name'], description: 'Detailed project records for the Prompt Builder.' },
  { id: 'stories', label: 'Behavioral stories (STAR)', group: 'profile', page: 'experienceBank', list: true, sensitivity: 'professional', titleKeys: ['title'] },
  { id: 'references', label: 'References', group: 'profile', list: true, sensitivity: 'personal', titleKeys: ['name', 'company'], description: 'Third-party contact details. Never included in prompts or exports.', context: ['reference'] },
  { id: 'workAuth', label: 'Work authorization', group: 'eligibility', list: true, sensitivity: 'sensitive', titleKeys: ['country'], description: 'One record per country. Answers for one country are never used for another.' },
  { id: 'preferences', label: 'Career preferences', group: 'eligibility', sensitivity: 'personal' },
  { id: 'compensation', label: 'Salary expectations', group: 'eligibility', sensitivity: 'personal' },
  { id: 'compensationContexts', label: 'Context-specific salary', group: 'eligibility', page: 'compensation', list: true, sensitivity: 'personal', titleKeys: ['country', 'role', 'currency'], description: 'Used instead of the default when the job matches the country, role or employment type.' },
  { id: 'availability', label: 'Availability', group: 'eligibility', sensitivity: 'personal' },
  { id: 'selfId', label: 'Self-identification', group: 'eligibility', sensitivity: 'sensitive', description: 'Entirely optional. Never inferred, never in prompts or exports, and only filled after you opt in and confirm each answer.' },
  { id: 'additional', label: 'Additional information', group: 'eligibility', sensitivity: 'personal' },
  { id: 'writing', label: 'Prompt settings', group: 'intelligence', sensitivity: 'professional' },
  { id: 'registration', label: 'Registration', group: 'settings', sensitivity: 'contact', description: 'Used on account creation forms. Passwords stay in your browser password manager.' },
  { id: 'documents', label: 'Documents', group: 'intelligence', sensitivity: 'personal' },
  { id: 'custom', label: 'Custom fields', group: 'intelligence', page: 'mappings', list: true, sensitivity: 'personal', titleKeys: ['label'] },
];

const SECTION_BY_ID = new Map(SECTIONS.map((s) => [s.id, s]));

// --- tiny readers for derive functions (kept local to avoid a cycle with profile/model) ---
const get = (p: Profile, section: string, key: string): Value => p.data[section]?.[key];
const rec = (p: Profile, section: string, i: number): Rec | undefined => p.lists[section]?.[i];
const str = (v: Value) => (v == null ? '' : String(v)).trim();
const join = (...parts: Value[]) => parts.map(str).filter(Boolean).join(' ') || undefined;
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

type Extra = Partial<Omit<FieldDef, 'id' | 'section' | 'key' | 'label' | 'type'>>;
const f = (section: string, key: string, label: string, type: FieldType, extra: Extra = {}): FieldDef => ({
  id: `${section}.${key}`,
  section,
  key,
  label,
  type,
  sensitivity: SECTION_BY_ID.get(section)!.sensitivity,
  ...extra,
});

const YES_NO_DECLINE = ['Yes', 'No', 'Decline to self-identify'];
const PROFICIENCY = ['Native', 'Fluent', 'Professional', 'Conversational', 'Basic'];
const MONTHS = 'month';

export const FIELDS: FieldDef[] = [
  // Personal identity
  f('personal', 'legalFirstName', 'Legal first name', 'text', { core: true, aliases: ['first name', 'given name', 'forename', 'legal first name', 'first'], autocomplete: ['given-name'] }),
  f('personal', 'legalMiddleName', 'Legal middle name', 'text', { aliases: ['middle name', 'legal middle name'], autocomplete: ['additional-name'] }),
  f('personal', 'legalLastName', 'Legal last name', 'text', { core: true, aliases: ['last name', 'surname', 'family name', 'legal last name', 'last'], autocomplete: ['family-name'] }),
  f('personal', 'preferredFirstName', 'Preferred first name', 'text', { aliases: ['preferred first name', 'preferred name', 'nickname', 'name you go by', 'chosen name', 'goes by'], autocomplete: ['nickname'], help: 'Leave empty to use your legal first name.', derive: (p) => get(p, 'personal', 'legalFirstName') }),
  f('personal', 'preferredMiddleName', 'Preferred middle name', 'text'),
  f('personal', 'preferredLastName', 'Preferred last name', 'text', { aliases: ['preferred last name', 'preferred surname'], derive: (p) => get(p, 'personal', 'legalLastName') }),
  f('personal', 'preferredFullName', 'Preferred full name', 'text', {
    aliases: ['preferred full name', 'display name'],
    derive: (p) => join(get(p, 'personal', 'preferredFirstName') || get(p, 'personal', 'legalFirstName'), get(p, 'personal', 'preferredLastName') || get(p, 'personal', 'legalLastName')),
  }),
  f('personal', 'fullName', 'Full legal name', 'text', {
    computed: true,
    aliases: ['full name', 'name', 'your name', 'legal name', 'full legal name', 'candidate name', 'applicant name', 'first and last name'],
    autocomplete: ['name'],
    derive: (p) => join(get(p, 'personal', 'legalFirstName'), get(p, 'personal', 'legalMiddleName'), get(p, 'personal', 'legalLastName')),
  }),
  f('personal', 'middleInitial', 'Middle initial', 'text', { computed: true, aliases: ['middle initial', 'mi'], derive: (p) => str(get(p, 'personal', 'legalMiddleName')).charAt(0) || undefined }),
  f('personal', 'initials', 'Initials', 'text', {
    computed: true,
    aliases: ['initials'],
    derive: (p) => ['legalFirstName', 'legalMiddleName', 'legalLastName'].map((k) => str(get(p, 'personal', k)).charAt(0)).join('').toUpperCase() || undefined,
  }),
  f('personal', 'prefix', 'Name prefix', 'enum', { options: ['Mr.', 'Ms.', 'Mrs.', 'Mx.', 'Dr.', 'Prof.'], aliases: ['prefix', 'name prefix', 'salutation'], autocomplete: ['honorific-prefix'] }),
  f('personal', 'suffix', 'Name suffix', 'enum', { options: ['Jr.', 'Sr.', 'II', 'III', 'IV'], aliases: ['suffix', 'name suffix'], autocomplete: ['honorific-suffix'] }),
  f('personal', 'pronouns', 'Pronouns', 'enum', { options: ['she/her', 'he/him', 'they/them', 'Prefer not to answer'], aliases: ['pronouns', 'preferred pronouns', 'preferred pronoun', 'pronoun'] }),

  // Contact
  f('contact', 'email', 'Primary email', 'email', { core: true, aliases: ['email', 'email address', 'e mail', 'primary email', 'e mail address', 'confirm email', 'confirm email address', 'confirm your email', 're enter email', 're enter email address', 'retype email', 'verify email', 'email confirmation'], autocomplete: ['email'] }),
  f('contact', 'altEmail', 'Alternative email', 'email', { aliases: ['alternative email', 'alternate email', 'secondary email'] }),
  f('contact', 'phone', 'Primary phone', 'phone', { core: true, aliases: ['phone', 'phone number', 'mobile', 'mobile number', 'mobile phone', 'cell', 'cell phone', 'telephone', 'contact number', 'primary phone'], autocomplete: ['tel', 'tel-national'], help: 'National number, without the country calling code.' }),
  f('contact', 'phoneType', 'Phone type', 'enum', { options: ['Mobile', 'Home', 'Work', 'Other'], aliases: ['phone type', 'phone device type', 'device type', 'type of phone'] }),
  f('contact', 'phoneCountryCode', 'Calling code', 'text', { aliases: ['country code', 'phone country code', 'dialing code', 'country dialing code', 'calling code', 'country phone code'], autocomplete: ['tel-country-code'], help: 'For example +1 or +44.' }),
  f('contact', 'phoneCountry', 'Phone number country', 'country', { help: 'Kept separate from where you live.' }),
  f('contact', 'preferredMethod', 'Preferred contact method', 'enum', { options: ['Email', 'Mobile phone', 'Home phone', 'Text message'], aliases: ['preferred contact method', 'preferred method of contact', 'contact preference', 'preferred contact', 'best way to contact you', 'how should we contact you'] }),
  f('contact', 'altPhone', 'Alternative phone', 'phone', { aliases: ['alternative phone', 'alternate phone', 'secondary phone', 'other phone'] }),
  f('contact', 'altPhoneType', 'Alternative phone type', 'enum', { options: ['Mobile', 'Home', 'Work', 'Other'] }),

  // Address
  f('address', 'line1', 'Address line 1', 'text', { core: true, aliases: ['address', 'address line 1', 'street address', 'street', 'address 1', 'street line 1'], autocomplete: ['address-line1', 'street-address'] }),
  f('address', 'line2', 'Address line 2', 'text', { aliases: ['address line 2', 'address 2', 'street line 2'], autocomplete: ['address-line2'] }),
  f('address', 'unit', 'Apartment or unit', 'text', { aliases: ['apartment', 'unit', 'apt', 'suite', 'unit number', 'apartment number'] }),
  f('address', 'country', 'Country or region', 'country', { core: true, aliases: ['country', 'country of residence', 'country region', 'country or region', 'country territory'], autocomplete: ['country', 'country-name'] }),
  f('address', 'region', 'Province or state', 'text', { core: true, aliases: ['state', 'province', 'region', 'state province', 'state or province', 'prefecture', 'state region'], autocomplete: ['address-level1'] }),
  f('address', 'city', 'City', 'text', { core: true, aliases: ['city', 'town', 'city town', 'locality'], autocomplete: ['address-level2'] }),
  f('address', 'county', 'County or district', 'text', { aliases: ['county', 'district'] }),
  f('address', 'postalCode', 'Postal or ZIP code', 'text', { core: true, aliases: ['zip', 'zip code', 'postal', 'postal code', 'postcode', 'zip postal code', 'postal zip code'], autocomplete: ['postal-code'] }),
  // Answered per question by finding your city, province or country in it (core/autofill/resolve.ts).
  f('address', 'residesIn', 'Lives in the place asked about', 'tristate', {
    computed: true,
    contextual: true,
    derive: () => undefined, // needs the question's wording, which only the resolver has
    aliases: ['currently reside in', 'do you reside in', 'reside in', 'currently live in', 'do you live in', 'live in', 'currently located in', 'are you located in', 'are you based in', 'reside within', 'live within', 'reside outside', 'live outside'],
  }),
  f('address', 'timezone', 'Current time zone', 'timezone', { aliases: ['time zone', 'timezone', 'current time zone'] }),
  f('address', 'location', 'Location (city, region, country)', 'text', {
    computed: true,
    aliases: ['location', 'current location', 'where are you located', 'city and state', 'city state', 'city and country', 'where are you based', 'located'],
    derive: (p) => [get(p, 'address', 'city'), get(p, 'address', 'region'), countryName(str(get(p, 'address', 'country')))].map(str).filter(Boolean).join(', ') || undefined,
  }),
  f('address', 'fullAddress', 'Full address', 'text', {
    computed: true,
    aliases: ['full address', 'mailing address', 'home address', 'current address'],
    derive: (p) =>
      [get(p, 'address', 'line1'), get(p, 'address', 'unit'), get(p, 'address', 'line2'), get(p, 'address', 'city'), get(p, 'address', 'region'), get(p, 'address', 'postalCode'), countryName(str(get(p, 'address', 'country')))]
        .map(str)
        .filter(Boolean)
        .join(', ') || undefined,
  }),

  // Links
  f('links', 'linkedin', 'LinkedIn', 'url', { core: true, aliases: ['linkedin', 'linkedin url', 'linkedin profile', 'linkedin profile url'] }),
  f('links', 'github', 'GitHub', 'url', { aliases: ['github', 'github url', 'github profile'] }),
  f('links', 'gitlab', 'GitLab', 'url', { aliases: ['gitlab', 'gitlab url'] }),
  f('links', 'portfolio', 'Portfolio', 'url', { aliases: ['portfolio', 'portfolio url', 'portfolio website', 'portfolio link'] }),
  f('links', 'website', 'Personal website', 'url', { aliases: ['website', 'personal website', 'personal site', 'blog', 'website url', 'other website', 'web site', 'url', 'web address'], autocomplete: ['url'] }),
  f('customLinks', 'label', 'Label', 'text'),
  f('customLinks', 'url', 'URL', 'url'),

  // Education
  f('education', 'school', 'School or institution', 'text', { core: true, aliases: ['school', 'university', 'institution', 'college', 'school name', 'university name', 'institution name', 'school or university', 'name of school'] }),
  f('education', 'accreditation', 'Accreditation', 'text'),
  f('education', 'degreeType', 'Degree type', 'enum', {
    core: true,
    options: ['High school', 'Associate', 'Bachelor', 'Master', 'MBA', 'Doctorate (PhD)', 'Professional (JD, MD)', 'Certificate', 'Diploma', 'Other'],
    aliases: ['degree', 'degree type', 'level of education', 'highest degree', 'education level', 'highest level of education'],
  }),
  f('education', 'degreeName', 'Degree name', 'text', {
    aliases: ['degree name', 'name of degree'],
    help: 'Leave empty to use "<degree type> of <field of study>".',
    derive: (p, i) => {
      const r = rec(p, 'education', i);
      return r?.degreeType && r?.fieldOfStudy ? `${r.degreeType} of ${r.fieldOfStudy}` : undefined;
    },
  }),
  f('education', 'fieldOfStudy', 'Field of study', 'text', { core: true, aliases: ['field of study', 'discipline', 'area of study', 'program', 'program of study'], derive: (p, i) => rec(p, 'education', i)?.major }),
  f('education', 'major', 'Major', 'text', { aliases: ['major', 'primary major'], derive: (p, i) => rec(p, 'education', i)?.fieldOfStudy }),
  f('education', 'minor', 'Minor', 'text', { aliases: ['minor'] }),
  f('education', 'specialization', 'Specialization', 'text', { aliases: ['specialization', 'concentration'] }),
  f('education', 'gpa', 'GPA', 'number', { aliases: ['gpa', 'grade point average', 'cgpa', 'cumulative gpa'], policy: { prompt: false } }),
  f('education', 'gpaScale', 'GPA scale', 'number', { aliases: ['gpa scale', 'gpa out of'] }),
  f('education', 'start', 'Start date', MONTHS, { aliases: ['start date', 'from', 'start', 'start month', 'start year', 'from month', 'from year'] }),
  f('education', 'end', 'End date', MONTHS, { aliases: ['end date', 'to', 'end', 'end month', 'end year', 'to month', 'to year'] }),
  f('education', 'expectedGraduation', 'Expected graduation', MONTHS, { aliases: ['expected graduation', 'expected graduation date', 'graduation date', 'graduation year', 'anticipated graduation'], derive: (p, i) => rec(p, 'education', i)?.end }),
  f('education', 'current', 'Currently studying', 'boolean', { aliases: ['currently studying', 'currently attending', 'i currently attend', 'currently enrolled'] }),
  f('education', 'status', 'Graduation status', 'enum', { options: ['Graduated', 'In progress', 'Incomplete', 'Withdrawn'], aliases: ['graduation status', 'did you graduate', 'degree status'] }),
  f('education', 'location', 'Location', 'text'),
  f('education', 'coursework', 'Relevant coursework', 'longtext', { aliases: ['relevant coursework', 'coursework'] }),
  f('education', 'accomplishments', 'Academic accomplishments', 'longtext'),
  f('education', 'honors', 'Honors and awards', 'longtext', { aliases: ['honors', 'awards', 'honors and awards'] }),
  f('education', 'description', 'Description', 'longtext'),

  // Work experience
  f('work', 'company', 'Company', 'text', { core: true, aliases: ['company', 'employer', 'company name', 'employer name', 'organization', 'current company', 'current employer', 'most recent employer', 'name of employer'], autocomplete: ['organization'] }),
  f('work', 'title', 'Job title', 'text', { core: true, aliases: ['job title', 'title', 'position', 'role', 'position title', 'current title', 'current job title', 'most recent title', 'current position'], autocomplete: ['organization-title'] }),
  f('work', 'department', 'Department', 'text', { aliases: ['department'] }),
  f('work', 'employmentType', 'Employment type', 'enum', { options: ['Full-time', 'Part-time', 'Contract', 'Internship', 'Freelance', 'Temporary', 'Volunteer'], aliases: ['employment type'] }),
  f('work', 'location', 'Location', 'text', { aliases: ['location', 'job location', 'work location', 'office location'] }),
  f('work', 'country', 'Country', 'country'),
  f('work', 'arrangement', 'Work arrangement', 'enum', { options: ['On-site', 'Hybrid', 'Remote'] }),
  f('work', 'start', 'Start date', MONTHS, { core: true, aliases: ['start date', 'from', 'start', 'start month', 'start year', 'from month', 'from year', 'date started'] }),
  f('work', 'end', 'End date', MONTHS, { aliases: ['end date', 'to', 'end', 'end month', 'end year', 'to month', 'to year', 'date ended'], help: 'Leave empty if this is your current role.' }),
  f('work', 'current', 'I currently work here', 'boolean', { aliases: ['i currently work here', 'currently employed', 'current role', 'currently work here', 'current job'] }),
  f('work', 'summary', 'Experience summary', 'longtext', { aliases: ['summary', 'role summary'] }),
  f('work', 'description', 'Job description', 'bullets', { aliases: ['description', 'job description', 'role description', 'describe your role', 'responsibilities', 'duties'] }),
  f('work', 'responsibilities', 'Responsibilities', 'longtext'),
  f('work', 'accomplishments', 'Accomplishments', 'longtext', { aliases: ['accomplishments', 'achievements', 'key achievements'] }),
  f('work', 'technologies', 'Technologies used', 'list'),
  f('work', 'metrics', 'Verified metrics', 'longtext', { help: 'Only numbers you can stand behind.' }),
  f('work', 'reasonForLeaving', 'Reason for leaving', 'text', { aliases: ['reason for leaving'], policy: { prompt: false } }),
  f('work', 'supervisor', 'Supervisor', 'text', { aliases: ['supervisor', 'supervisor name', 'manager name'], policy: { prompt: false }, help: 'Third-party information.' }),

  // Skills
  f('skills', 'name', 'Skill', 'text'),
  f('skills', 'aliases', 'Aliases', 'list'),
  f('skills', 'category', 'Category', 'enum', { options: ['language', 'framework', 'library', 'database', 'cloud', 'devops', 'data', 'ml', 'tool', 'design', 'methodology', 'soft', 'other'] }),
  f('skills', 'proficiency', 'Proficiency', 'enum', { options: ['Beginner', 'Intermediate', 'Advanced', 'Expert'] }),
  f('skills', 'years', 'Years of experience', 'number'),
  f('skills', 'lastUsed', 'Last used', MONTHS),
  f('skills', 'roles', 'Preferred for role types', 'list'),
  f('skills', 'related', 'Used in', 'list', { policy: { autofill: false }, help: 'Work, education and project records that used this skill.' }),
  f('skills', 'all', 'All skills', 'list', {
    computed: true,
    aliases: ['skills', 'technical skills', 'key skills', 'skills and expertise', 'areas of expertise', 'skill set', 'technologies', 'tools and technologies', 'type to add skills', 'add skills', 'add your skills', 'search skills'],
    derive: (p) => (p.lists.skills ?? []).map((s) => str(s.name)).filter(Boolean),
  }),

  // Certifications
  f('certifications', 'name', 'Certification', 'text', { aliases: ['certification', 'certification name', 'license', 'license or certification'] }),
  f('certifications', 'issuer', 'Issuing organization', 'text', { aliases: ['issuing organization', 'issuer', 'issued by'] }),
  f('certifications', 'issued', 'Issue date', MONTHS, { aliases: ['issue date', 'date issued'] }),
  f('certifications', 'expires', 'Expiration date', MONTHS, { aliases: ['expiration date', 'expiry date'] }),
  f('certifications', 'credentialId', 'Credential ID', 'text', { aliases: ['credential id'], policy: { prompt: false } }),
  f('certifications', 'url', 'Credential URL', 'url', { aliases: ['credential url'] }),
  f('certifications', 'skills', 'Associated skills', 'list'),
  f('certifications', 'description', 'Description', 'longtext'),

  // Languages
  f('languages', 'language', 'Language', 'text', { aliases: ['language'] }),
  f('languages', 'overall', 'Overall proficiency', 'enum', { options: PROFICIENCY, aliases: ['proficiency', 'language proficiency', 'level'] }),
  f('languages', 'speaking', 'Speaking', 'enum', { options: PROFICIENCY }),
  f('languages', 'reading', 'Reading', 'enum', { options: PROFICIENCY }),
  f('languages', 'writing', 'Writing', 'enum', { options: PROFICIENCY }),
  f('languages', 'native', 'Native or fluent (confirmed)', 'boolean'),

  // Experience Bank: projects
  f('projects', 'name', 'Project name', 'text'),
  f('projects', 'category', 'Category', 'enum', { options: ['Professional', 'Academic', 'Volunteer', 'Personal', 'Open source'] }),
  f('projects', 'description', 'Description', 'longtext'),
  f('projects', 'role', 'Your role', 'text'),
  f('projects', 'responsibilities', 'Responsibilities', 'longtext'),
  f('projects', 'technologies', 'Technologies', 'list'),
  f('projects', 'start', 'Start date', MONTHS),
  f('projects', 'end', 'End date', MONTHS),
  f('projects', 'challenges', 'Technical challenges', 'longtext'),
  f('projects', 'architecture', 'Architecture', 'longtext'),
  f('projects', 'decisions', 'Design decisions', 'longtext'),
  f('projects', 'tradeoffs', 'Trade-offs', 'longtext'),
  f('projects', 'problems', 'Problems solved', 'longtext'),
  f('projects', 'accomplishments', 'Accomplishments', 'longtext'),
  f('projects', 'outcomes', 'Verified outcomes', 'longtext'),
  f('projects', 'lessons', 'Lessons learned', 'longtext'),
  f('projects', 'github', 'GitHub URL', 'url'),
  f('projects', 'demo', 'Live demo URL', 'url'),
  f('projects', 'caseStudy', 'Case study URL', 'url'),
  f('projects', 'skills', 'Related skills', 'list'),
  f('projects', 'related', 'Related employment or education', 'text'),

  // Experience Bank: STAR stories
  f('stories', 'title', 'Title', 'text'),
  f('stories', 'situation', 'Situation', 'longtext'),
  f('stories', 'task', 'Task', 'longtext'),
  f('stories', 'action', 'Action', 'longtext'),
  f('stories', 'result', 'Result', 'longtext'),
  f('stories', 'skills', 'Skills demonstrated', 'list'),

  // References (third-party data)
  f('references', 'name', 'Name', 'text', { policy: { sync: false } }),
  f('references', 'title', 'Job title', 'text', { policy: { sync: false } }),
  f('references', 'company', 'Company', 'text', { policy: { sync: false } }),
  f('references', 'relationship', 'Relationship', 'text', { policy: { sync: false } }),
  f('references', 'email', 'Email', 'email', { policy: { sync: false } }),
  f('references', 'phone', 'Phone', 'phone', { policy: { sync: false } }),
  f('references', 'canShare', 'Permission to share', 'boolean', { policy: { sync: false }, help: 'Reference details are only filled when this is on.' }),

  // Work authorization, one record per country
  f('workAuth', 'country', 'Country', 'country', { core: true, policy: { confirm: false } }),
  f('workAuth', 'citizen', 'Citizen of this country', 'tristate', { contextual: true, policy: { confirm: false }, aliases: ['are you a citizen', 'citizen of', 'citizenship'] }),
  f('workAuth', 'permanentResident', 'Permanent resident', 'tristate', { contextual: true, policy: { confirm: false }, aliases: ['permanent resident', 'green card holder', 'lawful permanent resident'] }),
  f('workAuth', 'authorized', 'Legally authorized to work', 'tristate', {
    core: true,
    contextual: true,
    policy: { confirm: false },
    aliases: ['legally authorized to work', 'authorized to work', 'eligible to work', 'legally eligible to work', 'right to work', 'work authorization', 'legally entitled to work', 'permitted to work'],
  }),
  f('workAuth', 'sponsorshipNow', 'Requires sponsorship now', 'tristate', {
    core: true,
    contextual: true,
    policy: { confirm: false },
    aliases: ['require sponsorship', 'need sponsorship', 'require visa sponsorship', 'need visa sponsorship', 'currently require sponsorship', 'require employer sponsorship', 'sponsorship required', 'require a visa', 'employer support'],
  }),
  f('workAuth', 'sponsorshipFuture', 'Will require sponsorship in future', 'tristate', {
    core: true,
    contextual: true,
    policy: { confirm: false },
    aliases: ['in the future require sponsorship', 'future require sponsorship', 'require sponsorship in the future', 'need sponsorship in the future', 'will you require sponsorship', 'future sponsorship'],
  }),
  f('workAuth', 'sponsorshipEver', 'Requires sponsorship now or in future', 'tristate', {
    computed: true,
    contextual: true,
    policy: { confirm: false },
    aliases: ['now or in the future require sponsorship', 'now or in the future require visa sponsorship', 'now or in the future require', 'now or in the future', 'now or at any time in the future'],
    derive: (p, i) => {
      const r = rec(p, 'workAuth', i);
      if (!r) return undefined;
      if (r.sponsorshipNow === 'YES' || r.sponsorshipFuture === 'YES') return 'YES';
      if (r.sponsorshipNow === 'NO' && r.sponsorshipFuture === 'NO') return 'NO';
      return undefined;
    },
  }),
  f('workAuth', 'status', 'Work status', 'text', {
    computed: true,
    contextual: true,
    policy: { confirm: false },
    aliases: ['work status', 'citizenship status', 'residency status', 'legal status', 'work eligibility status', 'employment eligibility', 'status in canada', 'current status'],
    derive: (p, i) => {
      const r = rec(p, 'workAuth', i);
      if (!r) return undefined;
      if (r.citizen === 'YES') return 'Citizen';
      if (r.permanentResident === 'YES') return 'Permanent Resident';
      if (str(r.basis)) return str(r.basis);
      return r.authorized === 'YES' ? 'Work permit' : undefined;
    },
  }),
  f('workAuth', 'basis', 'Authorization basis', 'text', { contextual: true, aliases: ['authorization basis', 'visa type', 'work permit type', 'visa status', 'immigration status', 'type of work permit'] }),
  f('workAuth', 'expires', 'Authorization expires', 'date', { contextual: true, aliases: ['authorization expiration', 'visa expiration', 'permit expiry', 'work permit expiry', 'expiration date of work authorization'] }),
  f('workAuth', 'restrictions', 'Employment restrictions', 'longtext', { contextual: true }),
  f('workAuth', 'lastConfirmed', 'Last confirmed', 'date', { policy: { autofill: false } }),

  // Career preferences
  f('preferences', 'desiredTitles', 'Desired job titles', 'list', { core: true, policy: { prompt: true } }),
  f('preferences', 'industries', 'Preferred industries', 'list', { policy: { prompt: true } }),
  f('preferences', 'seniority', 'Preferred seniority', 'enum', { options: ['Intern', 'Entry level', 'Junior', 'Mid level', 'Senior', 'Staff', 'Principal', 'Manager', 'Director', 'Executive'], policy: { prompt: true } }),
  f('preferences', 'employmentTypes', 'Employment types', 'multi', { options: ['Full-time', 'Part-time', 'Contract', 'Internship', 'Temporary'], aliases: ['employment type', 'type of employment', 'job type'] }),
  f('preferences', 'countries', 'Countries you want to work in', 'list', { help: 'Two-letter country codes, e.g. US, CA.' }),
  f('preferences', 'cities', 'Preferred cities', 'list', { aliases: ['preferred location', 'preferred locations', 'preferred cities', 'location preference'] }),
  f('preferences', 'relocate', 'Willing to relocate', 'tristate', { contextual: true, aliases: ['willing to relocate', 'open to relocation', 'relocate', 'relocation'] }),
  f('preferences', 'arrangement', 'Work arrangements', 'multi', { options: ['On-site', 'Hybrid', 'Remote'], aliases: ['work arrangement', 'work preference', 'remote work preference', 'workplace type', 'work model'] }),
  f('preferences', 'travel', 'Willingness to travel', 'enum', { options: ['None', 'Up to 25%', 'Up to 50%', 'Up to 75%', '100%'], aliases: ['willing to travel', 'travel', 'willingness to travel'] }),
  f('preferences', 'hours', 'Preferred working hours', 'text', { aliases: ['preferred working hours', 'working hours'] }),
  f('preferences', 'commuteMinutes', 'Maximum commute (minutes)', 'number', { aliases: ['maximum commute', 'commute'] }),
  f('preferences', 'timezone', 'Preferred time zone', 'timezone'),
  f('preferences', 'clearance', 'Security clearance status', 'enum', { options: ['None', 'Active', 'Current', 'Inactive', 'Eligible'], contextual: true, aliases: ['security clearance', 'clearance', 'active clearance'], policy: { prompt: false, confirm: true } }),
  f('preferences', 'clearanceLevel', 'Clearance level', 'text', { contextual: true, aliases: ['clearance level'], policy: { prompt: false, confirm: true } }),

  // Compensation (context-dependent)
  f('compensation', 'expected', 'Expected salary', 'number', { contextual: true, aliases: ['expected salary', 'salary expectation', 'salary expectations', 'desired salary', 'salary requirements', 'compensation expectations', 'desired compensation', 'expected compensation', 'pay expectation', 'desired pay', 'target salary'] }),
  f('compensation', 'min', 'Minimum salary', 'number', { contextual: true, aliases: ['minimum salary', 'minimum expected salary', 'salary minimum'] }),
  f('compensation', 'max', 'Maximum salary', 'number', { contextual: true, aliases: ['maximum salary', 'salary maximum'] }),
  f('compensation', 'range', 'Preferred salary range', 'text', {
    computed: true,
    contextual: true,
    aliases: ['salary range', 'desired salary range', 'expected salary range', 'compensation range'],
    derive: (p) => {
      const [min, max, cur] = ['min', 'max', 'currency'].map((k) => get(p, 'compensation', k));
      return min && max ? `${min}-${max}${cur ? ` ${cur}` : ''}` : undefined;
    },
  }),
  f('compensation', 'currency', 'Currency', 'currency', { core: true, aliases: ['currency', 'salary currency'] }),
  f('compensation', 'period', 'Pay period', 'enum', { options: ['Annual', 'Monthly', 'Hourly'], aliases: ['pay period', 'salary period'] }),
  f('compensation', 'basis', 'Expectation covers', 'enum', { options: ['Base salary', 'Total compensation'] }),
  f('compensation', 'negotiable', 'Negotiable', 'boolean', { aliases: ['negotiable'] }),
  f('compensation', 'current', 'Current salary', 'number', { contextual: true, aliases: ['current salary', 'current compensation', 'current base salary', 'current pay'], help: 'Kept separate from expectations. Some jurisdictions forbid asking.' }),
  f('compensation', 'notes', 'Notes', 'longtext'),
  f('compensationContexts', 'country', 'Country', 'country'),
  f('compensationContexts', 'role', 'Role keywords', 'text', { help: 'Matched against the job title, e.g. "staff" or "machine learning".' }),
  f('compensationContexts', 'employmentType', 'Employment type', 'enum', { options: ['Full-time', 'Part-time', 'Contract', 'Internship'] }),
  f('compensationContexts', 'currency', 'Currency', 'currency'),
  f('compensationContexts', 'expected', 'Expected', 'number'),
  f('compensationContexts', 'min', 'Minimum', 'number'),
  f('compensationContexts', 'max', 'Maximum', 'number'),
  f('compensationContexts', 'period', 'Pay period', 'enum', { options: ['Annual', 'Monthly', 'Hourly'] }),

  // Availability (relative values are resolved at fill time)
  f('availability', 'immediate', 'Available immediately', 'boolean', { aliases: ['available immediately', 'immediately available'] }),
  f('availability', 'noticeWeeks', 'Notice period (weeks)', 'number', { contextual: true, aliases: ['notice period', 'notice period in weeks', 'how much notice'] }),
  f('availability', 'earliestStart', 'Earliest start date', 'date', {
    contextual: true,
    aliases: ['earliest start date', 'available start date', 'when can you start', 'available to start', 'date available', 'availability date', 'desired start date', 'start availability', 'when are you available to start'],
    help: 'Leave empty to compute it from your notice period on the day you apply.',
    derive: (p) => {
      const weeks = Number(get(p, 'availability', 'noticeWeeks'));
      if (get(p, 'availability', 'immediate')) return isoDate(new Date());
      return weeks > 0 ? isoDate(new Date(Date.now() + weeks * 7 * 86_400_000)) : undefined;
    },
  }),
  f('availability', 'preferredStart', 'Preferred start date', 'date', { aliases: ['preferred start date'] }),
  f('availability', 'fullTime', 'Available for full-time', 'tristate', { aliases: ['available for full time', 'full time availability'] }),
  f('availability', 'partTime', 'Available for part-time', 'tristate', { aliases: ['available for part time'] }),
  f('availability', 'internship', 'Available for internships', 'tristate'),
  f('availability', 'contract', 'Available for contract work', 'tristate'),
  f('availability', 'notes', 'Additional availability information', 'longtext', { aliases: ['availability'] }),

  // Self-identification (sensitive, all optional)
  f('selfId', 'gender', 'Gender', 'enum', { options: ['Woman', 'Man', 'Non-binary', 'Prefer to self-describe', 'Decline to self-identify'], aliases: ['gender', 'gender identity'] }),
  f('selfId', 'transgender', 'Transgender', 'enum', { options: YES_NO_DECLINE, aliases: ['transgender', 'identify as transgender'] }),
  f('selfId', 'sexualOrientation', 'Sexual orientation', 'enum', { options: ['Heterosexual', 'Gay', 'Lesbian', 'Bisexual', 'Asexual', 'Queer', 'Prefer to self-describe', 'Decline to self-identify'], aliases: ['sexual orientation'] }),
  f('selfId', 'lgbtq', 'LGBTQ+', 'enum', { options: YES_NO_DECLINE, aliases: ['lgbtq', 'lgbtqia', 'member of the lgbtq'] }),
  f('selfId', 'hispanicLatino', 'Hispanic or Latino', 'enum', { options: YES_NO_DECLINE, aliases: ['hispanic or latino', 'hispanic latino', 'are you hispanic'] }),
  f('selfId', 'race', 'Race', 'list', { aliases: ['race', 'racial background'], help: 'Several allowed. Use the wording you want forms to receive.', fallback: 'selfId.raceAlt' }),
  // Second choices have no aliases, so they are never matched to a form field on their own.
  f('selfId', 'raceAlt', 'Race, second choice', 'list', { help: 'Tried when a form has none of your first choice.' }),
  // Canadian Employment Equity questions.
  f('selfId', 'indigenous', 'Indigenous person (First Nations, Inuit, Métis)', 'enum', { options: YES_NO_DECLINE, aliases: ['indigenous person', 'identify as indigenous', 'identify as an indigenous', 'aboriginal person', 'aboriginal peoples'] }),
  f('selfId', 'visibleMinority', 'Member of a visible minority', 'enum', { options: YES_NO_DECLINE, aliases: ['visible minority', 'racialized person', 'racialized group'] }),
  f('selfId', 'ethnicity', 'Ethnicity', 'text', { aliases: ['ethnicity', 'ethnic background', 'race ethnicity'], fallback: 'selfId.ethnicityAlt' }),
  f('selfId', 'ethnicityAlt', 'Ethnicity, second choice', 'text', { help: 'Tried when a form has no option for your first choice.' }),
  f('selfId', 'veteran', 'Veteran status', 'enum', {
    options: ['I am not a protected veteran', 'I identify as one or more of the classifications of protected veteran', 'Decline to self-identify'],
    aliases: ['veteran status', 'protected veteran', 'veteran', 'military service', 'military status'],
  }),
  f('selfId', 'disability', 'Disability status', 'enum', {
    options: ['Yes, I have a disability (or previously had a disability)', 'No, I do not have a disability', 'I do not want to answer'],
    aliases: ['disability', 'disability status', 'have a disability', 'person with a disability', 'non visible disability', 'visible or non visible disability'],
  }),
  f('selfId', 'accommodations', 'Accommodation preferences', 'longtext', { aliases: ['accommodation', 'accommodations', 'reasonable accommodation'] }),

  // Additional information
  // Answered per job by comparing the hiring company with your work history (core/autofill/resolve.ts).
  f('additional', 'workedHere', 'Worked at this company before', 'tristate', {
    computed: true,
    derive: () => undefined, // needs the job's company, which only the resolver has
    contextual: true,
    aliases: ['previously employed', 'previously worked', 'ever worked for', 'ever been employed', 'ever worked at', 'worked for this company', 'worked at this company', 'worked here before', 'former employee', 'current or former employee', 'currently or previously employed', 'have you worked for', 'have you been employed by', 'prior employment with'],
  }),
  f('additional', 'anythingElse', 'Anything else we should know?', 'longtext', { aliases: ['anything else', 'additional information', 'anything else we should know', 'additional comments', 'is there anything else'] }),
  f('additional', 'careerGoals', 'Career goals', 'longtext', { aliases: ['career goals'] }),
  f('additional', 'achievements', 'Additional achievements', 'longtext'),
  f('additional', 'instructions', 'How applications should be completed', 'longtext', { help: 'Notes and exceptions for yourself and, if you choose, the Prompt Builder.' }),

  // Writing preferences for the Prompt Builder
  f('writing', 'tone', 'Tone', 'enum', { options: ['Professional', 'Warm', 'Confident', 'Concise', 'Enthusiastic'] }),
  f('writing', 'length', 'Response length', 'enum', { options: ['Short (50-100 words)', 'Medium (100-200 words)', 'Long (200-350 words)'] }),
  f('writing', 'instructions', 'Custom prompt instructions', 'longtext', { help: 'Appended to every generated prompt.' }),

  // Registration (no passwords)
  f('registration', 'email', 'Registration email', 'email', { help: 'Used instead of your primary email on account creation forms.' }),
  f('registration', 'name', 'Registration name', 'text'),

  // Upload targets, filled from the document library
  f('documents', 'resume', 'Resume / CV', 'file', { computed: true, aliases: ['resume', 'cv', 'resume cv', 'upload resume', 'attach resume', 'curriculum vitae'], derive: () => undefined }),
  f('documents', 'coverLetter', 'Cover letter', 'file', { computed: true, aliases: ['cover letter', 'upload cover letter', 'attach cover letter'], derive: () => undefined }),
  f('documents', 'transcript', 'Transcript', 'file', { computed: true, aliases: ['transcript', 'academic transcript', 'unofficial transcript'], derive: () => undefined }),

  // Custom local fields from Training Mode
  f('custom', 'label', 'Field name', 'text'),
  f('custom', 'value', 'Value', 'longtext'),
  f('custom', 'aliases', 'Recognized labels', 'list'),
];

const FIELD_BY_ID = new Map(FIELDS.map((x) => [x.id, x]));

export const getField = (id: string) => FIELD_BY_ID.get(id);
export const getSection = (id: string) => SECTION_BY_ID.get(id);
export const fieldsOf = (section: string) => FIELDS.filter((x) => x.section === section);

const DEFAULT_POLICY: Record<Sensitivity, FieldPolicy> = {
  professional: { autofill: true, confirm: false, prompt: true, sync: true },
  personal: { autofill: true, confirm: false, prompt: false, sync: true },
  contact: { autofill: true, confirm: false, prompt: false, sync: true },
  sensitive: { autofill: true, confirm: true, prompt: false, sync: false },
};

export function policyOf(field: FieldDef): FieldPolicy {
  const p = { ...DEFAULT_POLICY[field.sensitivity], ...field.policy };
  // Invariant: sensitive data never reaches prompts or automatic sync, whatever the override says.
  if (field.sensitivity === 'sensitive') p.prompt = p.sync = false;
  return p;
}
