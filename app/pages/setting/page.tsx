"use client";
import { useEffect, useRef, useState } from "react";
import Card from "@/app/components/Card";
import NavAndSidebar from "@/app/components/navAndSidebar";
import { useUser } from "@/app/contexts/UserContext";
import { useLanguage } from "@/app/contexts/LanguageContext";
import { FaCheckCircle } from "react-icons/fa";

// Saved in this browser only (no backend yet).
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
};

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
};

// Fields that must be filled before saving
const REQUIRED: (keyof Profile)[] = ["companyName", "fullName", "userEmail"];

const COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"];

// All page text in both languages. Edit here to change any wording.
const COPY = {
  en: {
    companyTitle: "Company Information",
    companySubtitle: "Tell us about your company. This is used when posting jobs and contacting candidates.",
    userTitle: "Your Information",
    userSubtitle: "The person managing this account.",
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
  const nameApplied = useRef(false);

  // load what was saved before
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setForm({ ...EMPTY_PROFILE, ...JSON.parse(raw) });
    } catch {
      // ignore a broken saved value
    }
    setLoaded(true);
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

  const hasErrors = (Object.keys(EMPTY_PROFILE) as (keyof Profile)[]).some((k) => errorFor(k));

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (hasErrors) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(form));
    } catch {
      // storage can be blocked; the page still works for this session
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
          </div>
        </Card>

        {/* SAVE */}
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="submit"
            className="px-8 py-3 text-sm font-semibold text-white bg-gradient-to-r from-indigo-600 to-blue-600 rounded-xl hover:from-indigo-700 hover:to-blue-700 transition shadow-sm"
          >
            {c.save}
          </button>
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
