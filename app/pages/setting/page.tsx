"use client";
import { useEffect, useRef, useState } from "react";
import Card from "@/app/components/Card";
import NavAndSidebar from "@/app/components/navAndSidebar";
import { useUser } from "@/app/contexts/UserContext";
import { useLanguage } from "@/app/contexts/LanguageContext";
import { FaCheckCircle, FaBuilding, FaUser } from "react-icons/fa";
import { DEFAULT_ATTACHMENT_ROWS } from "@/app/lib/attachmentDefaults";
import { supabase } from "@/app/lib/supabaseClient";

// Saved in Supabase (table user_settings, per logged-in user); localStorage is a fast fallback.
const STORAGE_KEY = "settingsProfile";

type Profile = {
  // company
  companyName: string;
  industry: string;
  companySize: string;
  website: string;
  careersPage: string;
  companyEmail: string;
  companyPhone: string;
  registrationId: string;
  country: string;
  city: string;
  address: string;
  about: string;
  // user
  fullName: string;
  jobTitle: string;
  department: string;
  userEmail: string;
  userPhone: string;
  attachments: string; // custom text, one entry per line
  // email templates (placeholders like {{candidate_name}} are filled in when the mail is sent)
  templateSelected: string;
  templateNotSelected: string;
  templateHired: string;
  templateInvitation: string;
};

const DEFAULT_TEMPLATE_SELECTED = [
  "Subject: Next steps for your application - {{job_title}}",
  "",
  "Dear {{candidate_name}},",
  "",
  "Thank you for your interest in the {{job_title}} position at {{company_name}}. We are pleased to let you know that you have been selected to move forward in our hiring process.",
  "",
  "Our team will contact you shortly to arrange the next steps. If you have any questions in the meantime, simply reply to this email.",
  "",
  "Kind regards,",
  "{{sender_name}}",
  "{{sender_title}}, {{company_name}}",
].join("\n");

const DEFAULT_TEMPLATE_NOT_SELECTED = [
  "Subject: Your application for {{job_title}}",
  "",
  "Dear {{candidate_name}},",
  "",
  "Thank you for taking the time to apply for the {{job_title}} position at {{company_name}} and for the effort you put into the process.",
  "",
  "After careful consideration, we have decided not to move forward with your application at this time. This was not an easy decision, and we encourage you to apply again for future openings that match your skills.",
  "",
  "We wish you every success in your career.",
  "",
  "Kind regards,",
  "{{sender_name}}",
  "{{sender_title}}, {{company_name}}",
].join("\n");

const DEFAULT_TEMPLATE_INVITATION = [
  "Subject: Interview invitation - {{job_title}} at {{company_name}}",
  "",
  "Dear {{candidate_name}},",
  "",
  "Thank you for applying for the {{job_title}} position at {{company_name}}. We were impressed by your profile and would like to invite you to an interview.",
  "",
  "Please reply to this email with the days and times that suit you best over the next week, and we will confirm a slot with you.",
  "",
  "We look forward to meeting you.",
  "",
  "Kind regards,",
  "{{sender_name}}",
  "{{sender_title}}, {{company_name}}",
].join("\n");

const DEFAULT_TEMPLATE_HIRED = [
  "Subject: Offer of employment - {{job_title}} at {{company_name}}",
  "",
  "Dear {{candidate_name}},",
  "",
  "Congratulations! We are delighted to offer you the position of {{job_title}} at {{company_name}}.",
  "",
  "We will send you the offer letter and the list of documents we need from you shortly. Please reply to this email to confirm that you would like to proceed.",
  "",
  "We look forward to welcoming you to the team.",
  "",
  "Kind regards,",
  "{{sender_name}}",
  "{{sender_title}}, {{company_name}}",
].join("\n");

const EMPTY_PROFILE: Profile = {
  companyName: "",
  industry: "",
  companySize: "",
  website: "",
  careersPage: "",
  companyEmail: "",
  companyPhone: "",
  registrationId: "",
  country: "",
  city: "",
  address: "",
  about: "",
  fullName: "",
  jobTitle: "",
  department: "",
  userEmail: "",
  userPhone: "",
  attachments: DEFAULT_ATTACHMENT_ROWS.join("\n"), // starting rows, can be edited or removed
  templateSelected: DEFAULT_TEMPLATE_SELECTED,
  templateNotSelected: DEFAULT_TEMPLATE_NOT_SELECTED,
  templateHired: DEFAULT_TEMPLATE_HIRED,
  templateInvitation: DEFAULT_TEMPLATE_INVITATION,
};

// Fields that must be filled before saving
const REQUIRED: (keyof Profile)[] = ["companyName", "fullName", "userEmail"];

// which fields live on which tab (used to flag a tab that still has errors)
const COMPANY_FIELDS: (keyof Profile)[] = [
  "companyName", "industry", "companySize", "website", "careersPage", "companyEmail",
  "companyPhone", "registrationId", "country", "city", "address", "about",
];
const USER_FIELDS: (keyof Profile)[] = ["fullName", "jobTitle", "department", "userEmail", "userPhone"];

const COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"];

// All page text in both languages. Edit here to change any wording.
const COPY = {
  en: {
    companyTitle: "Company Information",
    companySubtitle: "Tell us about your company. This is used when posting jobs and contacting candidates.",
    userTitle: "Your Information",
    userSubtitle: "The person managing this account.",
    attachments: "Attachments",
    templatesTitle: "Email Templates",
    templatesHint: "Used for the Confirmation Mail and the Interview Invitation. You can use {{candidate_name}}, {{job_title}}, {{company_name}}, {{sender_name}} and {{sender_title}}; they are filled in when the mail is sent. The first line (Subject: ...) is the subject.",
    templateSelected: "Selected",
    templateNotSelected: "Not Selected",
    templateHired: "To Be Hired",
    templateInvitation: "Interview Invitation",
    rowPlaceholder: "Type your own text...",
    addRow: "Add row",
    removeRow: "Remove row",
    companyName: "Company Name",
    industry: "Industry",
    industryPh: "e.g. Software, Healthcare",
    companySize: "Company Size",
    selectSize: "Select size",
    employees: "employees",
    website: "Website",
    careersPage: "Careers Page URL",
    companyEmail: "Company Email",
    companyPhone: "Company Phone",
    registrationId: "Registration / Tax ID",
    country: "Country",
    city: "City",
    address: "Address",
    about: "About the Company",
    aboutPh: "A short description candidates will see in job posts.",
    fullName: "Full Name",
    jobTitle: "Your Job Title",
    jobTitlePh: "e.g. HR Manager",
    department: "Department",
    userEmail: "Work Email",
    userPhone: "Phone",
    save: "Save Changes",
    saved: "Saved",
    savedMsg: "Your settings were saved.",
    required: "Required",
    invalidEmail: "Enter a valid email address",
    fixErrors: "Please fill in the highlighted fields.",
  },
  de: {
    companyTitle: "Unternehmensinformationen",
    companySubtitle: "Erzählen Sie uns von Ihrem Unternehmen. Die Angaben werden für Stellenanzeigen und die Kontaktaufnahme mit Kandidaten verwendet.",
    userTitle: "Ihre Angaben",
    userSubtitle: "Die Person, die dieses Konto verwaltet.",
    attachments: "Anhänge",
    templatesTitle: "E-Mail-Vorlagen",
    templatesHint: "Wird für die Bestätigungs-E-Mail und die Interview-Einladung verwendet. Verfügbar: {{candidate_name}}, {{job_title}}, {{company_name}}, {{sender_name}} und {{sender_title}}; sie werden beim Versand ersetzt. Die erste Zeile (Subject: ...) ist der Betreff.",
    templateSelected: "Ausgewählt",
    templateNotSelected: "Nicht ausgewählt",
    templateHired: "Einzustellen",
    templateInvitation: "Einladung zum Vorstellungsgespräch",
    rowPlaceholder: "Eigenen Text eingeben...",
    addRow: "Zeile hinzufügen",
    removeRow: "Zeile entfernen",
    companyName: "Firmenname",
    industry: "Branche",
    industryPh: "z. B. Software, Gesundheitswesen",
    companySize: "Unternehmensgröße",
    selectSize: "Größe wählen",
    employees: "Mitarbeitende",
    website: "Website",
    careersPage: "Karriereseite (URL)",
    companyEmail: "Firmen-E-Mail",
    companyPhone: "Firmentelefon",
    registrationId: "Handelsregister- / Steuernummer",
    country: "Land",
    city: "Stadt",
    address: "Adresse",
    about: "Über das Unternehmen",
    aboutPh: "Eine kurze Beschreibung, die Kandidaten in Stellenanzeigen sehen.",
    fullName: "Vollständiger Name",
    jobTitle: "Ihre Position",
    jobTitlePh: "z. B. HR-Managerin",
    department: "Abteilung",
    userEmail: "Geschäftliche E-Mail",
    userPhone: "Telefon",
    save: "Änderungen speichern",
    saved: "Gespeichert",
    savedMsg: "Ihre Einstellungen wurden gespeichert.",
    required: "Pflichtfeld",
    invalidEmail: "Bitte eine gültige E-Mail-Adresse eingeben",
    fixErrors: "Bitte füllen Sie die markierten Felder aus.",
  },
};

const inputBase =
  "w-full px-4 py-2.5 rounded-xl border text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 transition";
const inputOk = "border-slate-300 focus:ring-indigo-200 focus:border-indigo-400";
const inputBad = "border-red-300 bg-red-50/50 focus:ring-red-200 focus:border-red-400";

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

export default function Settings() {
  const { user, setUser } = useUser();
  const { language } = useLanguage();
  const c = language === "de" ? COPY.de : COPY.en;

  const [form, setForm] = useState<Profile>({ ...EMPTY_PROFILE });
  const [loaded, setLoaded] = useState(false);
  const [tried, setTried] = useState(false); // errors only show after Save is pressed
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const nameApplied = useRef(false);
  // the Attachments field is saved as one text; every line is one row
  const attachmentRows = form.attachments === "" ? [""] : form.attachments.split("\n");
  const [tab, setTab] = useState<"company" | "user">("company");

  // opened from the Hired Candidates gear icon (?tab=user&focus=attachments): show that field
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "user") setTab("user");
    const focus = params.get("focus") ?? "";
    if (focus === "attachments" || focus.startsWith("template")) {
      setTab("user");
      // wait one tick so the tab is on screen before scrolling / focusing
      const timer = setTimeout(() => {
        const box = document.getElementById(
          focus === "attachments" ? "attachments-field" : `field-${focus}`
        );
        box?.scrollIntoView({ behavior: "smooth", block: "center" });
        (box?.querySelector("input, textarea") as HTMLElement | null)?.focus();
      }, 150);
      return () => clearTimeout(timer);
    }
  }, []);

  // load what was saved before
  useEffect(() => {
  (async () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setForm({ ...EMPTY_PROFILE, ...JSON.parse(raw) });
    } catch {}

    if (supabase) {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (authUser) {
        const { data, error } = await supabase
          .from("user_settings")
          .select("profile")
          .eq("user_id", authUser.id)
          .maybeSingle();
        if (!error && data?.profile) {
          setForm({ ...EMPTY_PROFILE, ...data.profile });
        }
      }
    }
    setLoaded(true);
  })();
}, []);

  // show the saved name in the top bar too
  useEffect(() => {
    if (!loaded || nameApplied.current || !form.fullName.trim()) return;
    nameApplied.current = true;
    if (user.name !== form.fullName.trim()) setUser({ ...user, name: form.fullName.trim() });
  }, [loaded, form.fullName, user, setUser]);

  const update = (key: keyof Profile, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setSavedAt(null);
  };

  // returns the error text for a field, or "" when it is fine
  const errorFor = (key: keyof Profile): string => {
    const v = form[key].trim();
    if (REQUIRED.includes(key) && !v) return c.required;
    if (v && (key === "userEmail" || key === "companyEmail") && !isEmail(v)) return c.invalidEmail;
    return "";
  };

  const tabs = [
    { id: "company" as const, label: c.companyTitle, Icon: FaBuilding, fields: COMPANY_FIELDS },
    { id: "user" as const, label: c.userTitle, Icon: FaUser, fields: USER_FIELDS },
  ];

  const hasErrors = (Object.keys(EMPTY_PROFILE) as (keyof Profile)[]).some((k) => errorFor(k));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    setSaveError("");
    if (hasErrors) {
      // jump to the first tab that still has a problem
      setTab(COMPANY_FIELDS.some((k) => errorFor(k)) ? "company" : "user");
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(form));
    } catch {
      // storage can be blocked; the page still works for this session
    }

    if (!supabase) {
      setSaveError("Supabase is not configured.");
      return;
    }
    setSaving(true);
    const { data: { user: authUser } } = await supabase.auth.getUser();
    if (!authUser) {
      setSaving(false);
      setSaveError("You are not logged in. Please sign in again.");
      return;
    }
    const { error } = await supabase
      .from("user_settings")
      .upsert(
        { user_id: authUser.id, profile: form, updated_at: new Date().toISOString() },
        { onConflict: "user_id" }
      );
    setSaving(false);
    if (error) {
      console.error("Settings save failed:", error);
      setSaveError(error.message);
      return;
    }

    if (user.name !== form.fullName.trim()) setUser({ ...user, name: form.fullName.trim() });
    setSavedAt(Date.now());
  };

  // one labelled input; `required` adds the red star
  const field = (
    key: keyof Profile,
    label: string,
    opts: { type?: string; placeholder?: string; required?: boolean } = {}
  ) => {
    const err = tried ? errorFor(key) : "";
    return (
      <div>
        <label className="block text-sm font-semibold text-slate-700 mb-1.5">
          {label}
          {opts.required && <span className="text-red-500"> *</span>}
        </label>
        <input
          type={opts.type ?? "text"}
          value={form[key]}
          onChange={(e) => update(key, e.target.value)}
          placeholder={opts.placeholder}
          aria-invalid={!!err}
          className={`${inputBase} ${err ? inputBad : inputOk}`}
        />
        {err && <p className="mt-1 text-[11px] font-medium text-red-500">{err}</p>}
      </div>
    );
  };

  return (
    <NavAndSidebar
      pageInfo={[
        "Settings",
        "Manage your company profile and account details.",
        "setting",
      ]}
      user={[
        user.name,
        user.profilePic,
        user.notificationNumber,
        user.purchasePlan,
        user.WebHook_Url["setting"],
      ]}
    >
      <form onSubmit={handleSave} noValidate className="w-full space-y-6">
        <div className="flex flex-col gap-5">
          {/* HORIZONTAL BAR */}
          <nav
            aria-label="Settings sections"
            className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
          >
            {tabs.map((tb) => {
              const active = tab === tb.id;
              const hasProblem = tried && tb.fields.some((k) => errorFor(k));
              return (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setTab(tb.id)}
                  aria-current={active ? "page" : undefined}
                  className={
                    "flex items-center gap-2.5 whitespace-nowrap rounded-lg px-5 py-2.5 text-sm font-semibold transition " +
                    (active
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100")
                  }
                >
                  <tb.Icon className="h-4 w-4 shrink-0" />
                  <span>{tb.label}</span>
                  {hasProblem && <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" aria-label={c.required} />}
                </button>
              );
            })}
          </nav>

          {/* TAB CONTENT: both stay mounted so nothing typed is lost when switching */}
          <div className="min-w-0 flex-1">
            <div className={tab === "company" ? "" : "hidden"}>
                {/* COMPANY */}
                <Card
                  header={
                    <div className="py-1">
                      <h2 className="text-xl font-bold text-slate-800">{c.companyTitle}</h2>
                      <p className="text-sm text-slate-400 mt-1">{c.companySubtitle}</p>
                    </div>
                  }
                >
                  <div className="space-y-5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      {field("companyName", c.companyName, { required: true })}
                      {field("industry", c.industry, { placeholder: c.industryPh })}

                      <div>
                        <label className="block text-sm font-semibold text-slate-700 mb-1.5">{c.companySize}</label>
                        <select
                          value={form.companySize}
                          onChange={(e) => update("companySize", e.target.value)}
                          className={`${inputBase} ${inputOk}`}
                        >
                          <option value="">{c.selectSize}</option>
                          {COMPANY_SIZES.map((s) => (
                            <option key={s} value={s}>
                              {s} {c.employees}
                            </option>
                          ))}
                        </select>
                      </div>
                      {field("registrationId", c.registrationId)}

                      {field("website", c.website, { type: "url", placeholder: "https://" })}
                      {field("careersPage", c.careersPage, { type: "url", placeholder: "https://" })}

                      {field("companyEmail", c.companyEmail, { type: "email" })}
                      {field("companyPhone", c.companyPhone, { type: "tel" })}

                      {field("country", c.country)}
                      {field("city", c.city)}
                    </div>

                    {field("address", c.address)}

                    <div>
                      <label className="block text-sm font-semibold text-slate-700 mb-1.5">{c.about}</label>
                      <textarea
                        value={form.about}
                        onChange={(e) => update("about", e.target.value)}
                        placeholder={c.aboutPh}
                        rows={4}
                        className={`${inputBase} ${inputOk}`}
                      />
                    </div>
                  </div>
                </Card>

            </div>
            <div className={tab === "user" ? "" : "hidden"}>
                {/* USER */}
                <Card
                  header={
                    <div className="py-1">
                      <h2 className="text-xl font-bold text-slate-800">{c.userTitle}</h2>
                      <p className="text-sm text-slate-400 mt-1">{c.userSubtitle}</p>
                    </div>
                  }
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                    {field("fullName", c.fullName, { required: true })}
                    {field("jobTitle", c.jobTitle, { placeholder: c.jobTitlePh })}
                    {field("department", c.department)}
                    {field("userPhone", c.userPhone, { type: "tel" })}
                    {field("userEmail", c.userEmail, { type: "email", required: true })}

                    {/* ATTACHMENTS: ONE field that holds many rows (saved as one text, a row per line) */}
                    <div id="attachments-field">
                      <label className="block text-sm font-semibold text-slate-700 mb-1.5">{c.attachments}</label>
                      <div className="overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-200">
                        {attachmentRows.map((row, i) => (
                          <div key={i} className="flex items-center gap-2 border-b border-slate-200 px-4">
                            <input
                              type="text"
                              value={row}
                              onChange={(e) =>
                                update(
                                  "attachments",
                                  attachmentRows.map((r, n) => (n === i ? e.target.value : r)).join("\n")
                                )
                              }
                              placeholder={c.rowPlaceholder}
                              className="min-w-0 flex-1 bg-transparent py-2.5 text-sm text-slate-800 placeholder-slate-400 outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                update("attachments", attachmentRows.filter((_, n) => n !== i).join("\n"))
                              }
                              aria-label={c.removeRow}
                              title={c.removeRow}
                              className="shrink-0 text-slate-400 hover:text-rose-600"
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => update("attachments", [...attachmentRows, ""].join("\n"))}
                          className="flex w-full items-center gap-1.5 bg-slate-50 px-4 py-2 text-xs font-semibold text-blue-600 hover:bg-slate-100"
                        >
                          <span className="text-base leading-none">+</span>
                          {c.addRow}
                        </button>
                      </div>
                    </div>

                    {/* EMAIL TEMPLATES: one box per final status */}
                    <div className="sm:col-span-2 border-t border-slate-200 pt-5">
                      <h3 className="text-base font-bold text-slate-800">{c.templatesTitle}</h3>
                      <p className="mt-1 text-xs text-slate-400">{c.templatesHint}</p>
                    </div>
                    {(
                      [
                        ["templateSelected", c.templateSelected],
                        ["templateNotSelected", c.templateNotSelected],
                        ["templateHired", c.templateHired],
                        ["templateInvitation", c.templateInvitation],
                      ] as [keyof Profile, string][]
                    ).map(([key, label]) => (
                      <div key={key} id={`field-${key}`} className="sm:col-span-2">
                        <label className="block text-sm font-semibold text-slate-700 mb-1.5">{label}</label>
                        <textarea
                          value={form[key]}
                          onChange={(e) => update(key, e.target.value)}
                          rows={10}
                          className={`${inputBase} ${inputOk} font-mono text-[13px] leading-relaxed`}
                        />
                      </div>
                    ))}
                  </div>
                </Card>

            </div>
          </div>
        </div>

        {/* SAVE */}
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="submit"
            disabled={saving}
            className="px-8 py-3 text-sm font-semibold text-white bg-gradient-to-r from-indigo-600 to-blue-600 rounded-xl hover:from-indigo-700 hover:to-blue-700 transition shadow-sm disabled:opacity-60"
          >
            {saving ? "Saving..." : c.save}
          </button>
          {saveError && <p className="text-sm text-red-600">{saveError}</p>}
          {tried && hasErrors && <p className="text-sm text-red-600">{c.fixErrors}</p>}
          {savedAt && !hasErrors && (
            <p className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-600">
              <FaCheckCircle className="w-4 h-4" />
              {c.savedMsg}
            </p>
          )}
        </div>
      </form>
    </NavAndSidebar>
  );
}
