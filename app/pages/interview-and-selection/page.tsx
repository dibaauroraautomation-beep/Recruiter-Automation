"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentProps } from "react";
import NavAndSidebar from "@/app/components/navAndSidebar";
import TableComponent, { type TableData } from "@/app/components/TableComponent";
import { useEvaluations } from "@/app/hooks/useEvaluations";
import { useUser } from "@/app/contexts/UserContext";
import { FaChevronDown, FaChevronUp } from "react-icons/fa";
import { useMinScoreSetting } from "@/app/hooks/useMinScoreSetting";
import { supabase } from "@/app/lib/supabaseClient";
import Link from "next/link";
type NavProps = ComponentProps<typeof NavAndSidebar>;

/* ------------------------------------------------------------------ */
/* Config                                                              */
/* ------------------------------------------------------------------ */
export const dynamic = "force-dynamic";
// Called with ?uuid=<supabase user id>&email=<login email>; its reply fills the table.
// The test URL only works while the n8n node is listening. Switch to /webhook/getCandidateData when live.
// const CANDIDATE_DATA_URL = "https://n8naurora.duckdns.org/webhook-test/getCandidateData";
const CANDIDATE_DATA_URL = "https://n8naurora.duckdns.org/webhook/getCandidateData"; // production
// Called (GET) when the Confirmation Mail button is clicked:
//   ?uuid=<login user id>&email=<login email>&StatusForShortListed=<dropdown status>&candidateEmail=...&candidateName=...&jobTitle=...
// The test URL only works while the n8n node is listening. Switch to /webhook/sendConfirmationMail when live.
// const CONFIRMATION_MAIL_URL = "https://n8naurora.duckdns.org/webhook-test/sendConfirmationMail";
const CONFIRMATION_MAIL_URL = "https://n8naurora.duckdns.org/webhook/sendConfirmationMail"; // production

// Called (GET) every time a Final Status option is picked:
//   ?uuid=<login user id>&email=<login email>&StatusForShortListed=<value>&candidateEmail=<candidate email>&candidateName=<name>
// The test URL only works while the n8n node is listening ("Listen for test event").
// Switch to the production URL below once the workflow is active.
// const STATUS_WEBHOOK_URL = "https://n8naurora.duckdns.org/webhook-test/updateStatusForShortListed";
const STATUS_WEBHOOK_URL = "https://n8naurora.duckdns.org/webhook/updateStatusForShortListed";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type SelectionStatus = "pending" | "selected" | "not_selected" | "hired";
type SortKey = "totalScore" | "cvScore" | "interviewScore" | "name";
type SortOrder = "desc" | "asc";

interface Candidate {
  id: string; // stable key — email when available
  name: string;
  role: string;
  email: string;
  phone: string;
  cvScore: number;
  cvLink: string;
  aiConfidenceLevel: string;
  strengths: string;
  gapRisk: string;
  summary: string;
  salary: string;
  noticePeriod: string;
  skills: string;
  experience: string;
  // aiAssessment: string;
  mustHaveRequirements: string;
  // Final Status as it arrives in the n8n data (if the table has that column)
  dataStatus?: SelectionStatus;
}

interface Breakdown {
  appearance: string;
  interpersonal: string;
  technical: string;
  problemSolving: string;
  communication: string;
}

const CRITERIA: { key: keyof Breakdown; label: string; max: number }[] = [
  { key: "appearance", label: "Professional Appearance", max: 10 },
  { key: "interpersonal", label: "Interpersonal Skills & Cultural Fit", max: 10 },
  { key: "technical", label: "Technical Knowledge & Skills", max: 40 },
  { key: "problemSolving", label: "Problem-Solving & Critical Thinking", max: 20 },
  { key: "communication", label: "Communication Skills", max: 20 },
];

const EMPTY_BREAKDOWN: Breakdown = {
  appearance: "",
  interpersonal: "",
  technical: "",
  problemSolving: "",
  communication: "",
};

const STATUS_OPTIONS: { value: SelectionStatus; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "selected", label: "Selected" },
  { value: "not_selected", label: "Not Selected" },
  { value: "hired", label: "To Be Hired" },
];
const NOT_AVAILABLE = "Not Available";
/* ------------------------------------------------------------------ */
/* Webhook column mapping                                              */
/* ------------------------------------------------------------------ */

const KEY_ALIASES: Record<string, string[]> = {
  fullname: ["fullname", "name", "candidatename"],
  formtitle: ["formtitle", "jobtitle", "title"],
  email: ["email", "emailaddress"],
  finalstatus: ["statusforshortlisted", "shortlistedstatus", "finalstatus", "status", "selectionstatus", "candidatestatus"],
  atsscore: ["atsscore", "score", "ats", "candidatescore", "cvscore"],
  phoneno: ["phoneno", "phone", "phonenumber"],
  cvlink: ["cvlink", "cv", "resumelink"],
  aiconfidencelevel: ["aiconfidencelevel", "confidence", "aiconfidence"],
  strengths: ["strengths", "strenghs"],
  gaprisk: ["gaprisk", "gap", "risk", "potentialgap"],
  summarycomment: ["summarycomment", "summary", "comment"],
  salary: ["salary", "expectedsalary"],
  noticeperiod: ["noticeperiod", "notice"],
  skills: ["skills", "expertise"],
  experience: ["experience", "yearsofexperience", "exp"],
  // aiassesment: ["aiassesment", "aiassessment", "AIassesment"],
  musthaverequirements: ["musthaverequirements", "musthaveskill", "musthaverequirement", "mandatoryrequirements", "requirements"],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// Turns the text in the n8n "Final Status" column into one of the dropdown values.
// Accepts the stored value ("not_selected", "hired") and the label ("Not Selected", "To Be Hired").
function parseStatus(raw?: string): SelectionStatus | undefined {
  const v = norm(raw ?? "");
  if (v === "pending") return "pending";
  if (v === "selected") return "selected";
  if (v === "notselected" || v === "rejected" || v === "declined") return "not_selected";
  if (v === "hired" || v === "tobehired") return "hired";
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Columns Configuration                                               */
/* ------------------------------------------------------------------ */
// Data columns kept on this page. The rest (email, phone, CV link, strengths, ...)
// now live on the Shortlisted Candidates page.
const COLUMNS: { key: string; label: string; width: string }[] = [
  { key: "formtitle", label: "Job Title", width: "12%" },
  { key: "fullname", label: "Full Name", width: "11%" },
  { key: "atsscore", label: "Candidate Match", width: "8%" },
];

function resolveKey(rawHeaders: string[], key: string): string | null {
  const map = new Map(rawHeaders.map((h) => [norm(h), h]));
  for (const alias of KEY_ALIASES[key] ?? [key]) {
    const hit = map.get(norm(alias));
    if (hit) return hit;
  }
  return null;
}

function toNumber(value: unknown): number {
  const parsed = Number(String(value ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function cleanValue(value: unknown): string {
  const str = String(value ?? "").trim();
  return str.toLowerCase() === "null" ? "" : str;
}

function parseMustHave(raw: string): { met: number; total: number } | null {
  const match = raw.match(/(\d+)\s*(?:\/|of|out of)\s*(\d+)/i);
  if (!match) return null;
  return { met: Number(match[1]), total: Number(match[2]) };
}

function getAiRecommendation(
  cvScore: number,
  interviewScore: number | null,
  total: number | null,
  mustHave: { met: number; total: number } | null
): { verdict: "Hire" | "Do Not Hire" | "Manual Review"; reason: string } {
  if (interviewScore === null || total === null) {
    return { verdict: "Manual Review", reason: "Interview score not yet recorded." };
  }

  if (mustHave && mustHave.total > 0) {
    const ratio = mustHave.met / mustHave.total;
    if (ratio < 0.75) {
      return {
        verdict: "Do Not Hire",
        reason: `Only ${mustHave.met} of ${mustHave.total} mandatory requirements met.`,
      };
    }
  }

  if (total >= 80) {
    return { verdict: "Hire", reason: `Strong total score (${total.toFixed(1)}) with mandatory requirements met.` };
  }
  if (total >= 60) {
    return { verdict: "Manual Review", reason: `Moderate total score (${total.toFixed(1)}); review interview notes.` };
  }
  return { verdict: "Do Not Hire", reason: `Low total score (${total.toFixed(1)}).` };
}

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" className="h-4 w-4" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.2-3.2" />
    </svg>
  );
}

function FilterIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
      <path d="M3 5h18l-7 8v6l-4 2v-8Z" />
    </svg>
  );
}

function SortIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" className="h-4 w-4" aria-hidden="true">
      <path d="M4 7h14M4 12h10M4 17h6" />
    </svg>
  );
}

function EditIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3" aria-hidden="true">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/* Helper function to truncate text to first 5 words */
function truncateToFiveWords(text: string): { truncated: string; isTruncated: boolean } {
  if (!text) return { truncated: "", isTruncated: false };
  const words = text.trim().split(/\s+/);
  if (words.length <= 5) return { truncated: text, isTruncated: false };
  return { truncated: words.slice(0, 5).join(" ") + "…", isTruncated: true };
}

/* Component for rendering expandable text cells */
function ExpandableTextCell({
  text,
  isExpanded,
  onToggle,
}: {
  text: string;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  if (text === NOT_AVAILABLE) return <p className="text-xs italic text-slate-400">{NOT_AVAILABLE}</p>;
  const { truncated, isTruncated } = truncateToFiveWords(text);
  return (
    <div className="flex items-start gap-2 min-w-0">
      <p className="text-xs text-slate-600 min-w-0 flex-1 whitespace-pre-wrap break-words">
        {isExpanded ? text : truncated}
      </p>
      {isTruncated && (
        <button
          type="button"
          onClick={onToggle}
          className="mt-0.5 shrink-0 text-slate-400 hover:text-slate-700"
          aria-label={isExpanded ? "Collapse" : "Expand"}
          aria-expanded={isExpanded}
        >
          {isExpanded ? <FaChevronUp className="w-3 h-3" /> : <FaChevronDown className="w-3 h-3" />}
        </button>
      )}
    </div>
  );
}

function ValueOrNotAvailable({ text }: { text: string }) {
  if (text === NOT_AVAILABLE) {
    return <span className="text-xs italic text-slate-400">{NOT_AVAILABLE}</span>;
  }
  return <>{text}</>;
}

/* ------------------------------------------------------------------ */
/* Cell renderers                                                      */
/* ------------------------------------------------------------------ */

function CvScoreBar({ value }: { value: number }) {
  const safe = Math.max(0, Math.min(100, value));
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full bg-teal-500" style={{ width: `${safe}%` }} />
      </div>
      <span className="w-9 text-sm font-medium text-slate-700">{safe}%</span>
    </div>
  );
}

/** Pen icon only until a score exists, then score + pen. */
function InterviewScoreCell({
  value,
  onEdit,
}: {
  value: number | null;
  onEdit: () => void;
}) {
  const safe = value === null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className="flex items-center gap-2">
      {value !== null && (
        <>
          <span className="w-8 text-sm font-medium text-slate-700">{safe}</span>
          <div className="h-2 w-14 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-teal-500" style={{ width: `${safe}%` }} />
          </div>
        </>
      )}
      <button
        type="button"
        onClick={onEdit}
        className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
        aria-label={value === null ? "Add interview score" : "Edit interview score"}
      >
        <EditIcon />
      </button>
    </div>
  );
}

function TotalScoreCell({ value }: { value: number | null }) {
  if (value === null) return <span className="text-xs italic text-slate-400">—</span>;
  return (
    <span className="inline-flex items-center rounded-md bg-slate-800 px-2.5 py-1 text-xs font-semibold text-white">
      {value.toFixed(1)}
    </span>
  );
}

function RecommendationBadge({
  verdict,
  reason,
}: {
  verdict: "Hire" | "Do Not Hire" | "Manual Review";
  reason: string;
}) {
  const tone =
    verdict === "Hire"
      ? "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-300"
      : verdict === "Do Not Hire"
        ? "bg-rose-100 text-rose-600 ring-1 ring-rose-300"
        : "bg-amber-100 text-amber-700 ring-1 ring-amber-300";
  return (
    <div className="space-y-1">
      <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>
        {verdict}
      </span>
      <p className="text-xs text-slate-500 whitespace-pre-wrap break-words">{reason}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function InterviewEvaluationPage() {
  const { user: contextUser } = useUser();


  const user: NavProps["user"] = [
    contextUser.name,
    contextUser.profilePic,
    contextUser.notificationNumber,
    contextUser.purchasePlan,
    contextUser.WebHook_Url["InterviewEvaluation"] || "WebHook_Url:InterviewEvaluation",
  ];

  /* ---------------- fetched candidate data ---------------- */
  const [datas, setDatas] = useState<TableData | null>(null);

  /* ---------------- logged-in Supabase user (uuid + email sent to the webhook) ---------------- */
  const [authInfo, setAuthInfo] = useState<{ uuid: string; email: string } | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  useEffect(() => {
    let active = true;
    (async () => {
      if (supabase) {
        const { data } = await supabase.auth.getUser();
        if (active && data.user) {
          setAuthInfo({ uuid: data.user.id, email: data.user.email ?? "" });
        }
      }
      if (active) setAuthChecked(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  /* ---------------- persisted evaluations (Supabase) ---------------- */
  const { rows: evals, loading: evalsLoading, saveEvaluation } = useEvaluations();

  const interviewScores = useMemo(() => {
    const map: Record<string, number> = {};
    for (const row of Object.values(evals)) {
      if (row.interview_score !== null && row.interview_score !== undefined) {
        map[row.candidate_key] = Number(row.interview_score);
      }
    }
    return map;
  }, [evals]);

  const statuses = useMemo(() => {
    const map: Record<string, SelectionStatus> = {};
    for (const row of Object.values(evals)) {
      if (row.status) map[row.candidate_key] = row.status as SelectionStatus;
    }
    return map;
  }, [evals]);

  const feedbacks = useMemo(() => {
    const map: Record<string, string> = {};
    for (const row of Object.values(evals)) {
      if (row.feedback) map[row.candidate_key] = row.feedback;
    }
    return map;
  }, [evals]);

  const sentMails = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const row of Object.values(evals)) {
      if (row.mail_sent) map[row.candidate_key] = true;
    }
    return map;
  }, [evals]);

  /* ---------------- ui state ---------------- */
  const { minScoreInput, setMinScoreInput } = useMinScoreSetting();
  const [search, setSearch] = useState<string>("");
  const [sortKey, setSortKey] = useState<SortKey>("totalScore");
  const [sortOrder, setSortOrder] = useState<SortOrder>("desc");
  const [sortOpen, setSortOpen] = useState<boolean>(false);
  const [scoreFor, setScoreFor] = useState<Candidate | null>(null);
  const [scoreDraft, setScoreDraft] = useState<Breakdown>(EMPTY_BREAKDOWN);
  const [statusOpenFor, setStatusOpenFor] = useState<string | null>(null);
  // status picked in this browser session; shown immediately and wins until the page reloads
  const [localStatuses, setLocalStatuses] = useState<Record<string, SelectionStatus>>({});
  // screen position of the open status menu (fixed, so the table's scroll box can't clip it)
  const [statusMenuPos, setStatusMenuPos] = useState<{ top: number; left: number } | null>(null);

  // the menu is positioned on screen, so close it if the page scrolls or resizes
  useEffect(() => {
    if (!statusOpenFor) return;
    const close = () => setStatusOpenFor(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [statusOpenFor]);
  const [toast, setToast] = useState<string>("");
  const [sendingMail, setSendingMail] = useState<string | null>(null);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());

  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const [tableScrollWidth, setTableScrollWidth] = useState<number>(3800);
  const isSyncingScroll = useRef(false);


  /* ---------------- feedback modal state ---------------- */
  const [feedbackFor, setFeedbackFor] = useState<Candidate | null>(null);
  const [feedbackDraft, setFeedbackDraft] = useState<string>("");
  const [feedbackMode, setFeedbackMode] = useState<"view" | "edit">("edit");
  const [detailForId, setDetailForId] = useState<string | null>(null);

  const minScore = useMemo(() => {
    const parsed = Number(minScoreInput);
    if (!Number.isFinite(parsed)) return 0;
    return Math.max(0, Math.min(100, parsed));
  }, [minScoreInput]);

  /* ---------------- webhook rows -> candidates ---------------- */
  const candidates: Candidate[] = useMemo(() => {
    if (!datas) return [];
    const rawHeaders = Object.keys(datas);
    if (rawHeaders.length === 0) return [];

    const nameKey = resolveKey(rawHeaders, "fullname");
    const titleKey = resolveKey(rawHeaders, "formtitle");
    const emailKey = resolveKey(rawHeaders, "email");
    const scoreKey = resolveKey(rawHeaders, "atsscore");
    const phoneKey = resolveKey(rawHeaders, "phoneno");
    const cvLinkKey = resolveKey(rawHeaders, "cvlink");
    const aiConfidenceKey = resolveKey(rawHeaders, "aiconfidencelevel");
    const strengthsKey = resolveKey(rawHeaders, "strengths");
    const gapRiskKey = resolveKey(rawHeaders, "gaprisk");
    const summaryKey = resolveKey(rawHeaders, "summarycomment");
    const salaryKey = resolveKey(rawHeaders, "salary");
    const noticePeriodKey = resolveKey(rawHeaders, "noticeperiod");
    const skillsKey = resolveKey(rawHeaders, "skills");
    const experienceKey = resolveKey(rawHeaders, "experience");
    // const aiAssessmentKey = resolveKey(rawHeaders, "aiassesment");
    const mustHaveKey = resolveKey(rawHeaders, "musthaverequirements");
    const finalStatusKey = resolveKey(rawHeaders, "finalstatus");
    const rowCount = Array.isArray(datas[rawHeaders[0]]) ? datas[rawHeaders[0]].length : 0;

    const list: Candidate[] = [];
    for (let i = 0; i < rowCount; i++) {
      const name = nameKey ? String(datas[nameKey][i] ?? "") : "";
      if (!name || name.toLowerCase() === "null") continue;

      const email = emailKey ? String(datas[emailKey][i] ?? "") : "";

      list.push({
        // email is stable across reorders; index fallback only if email is missing
        id: email && email.toLowerCase() !== "null" ? email : `row-${i}`,
        name,
        role: titleKey ? (cleanValue(datas[titleKey]?.[i]) || NOT_AVAILABLE) : NOT_AVAILABLE,
        email,
        phone: phoneKey ? cleanValue(datas[phoneKey]?.[i]) : "",
        cvScore: scoreKey ? toNumber(datas[scoreKey][i]) : 0,
        cvLink: cvLinkKey ? cleanValue(datas[cvLinkKey]?.[i]) : "",
        aiConfidenceLevel: aiConfidenceKey ? cleanValue(datas[aiConfidenceKey]?.[i]) : "",
        strengths: strengthsKey ? cleanValue(datas[strengthsKey]?.[i]) : "",
        gapRisk: gapRiskKey ? cleanValue(datas[gapRiskKey]?.[i]) : "",

        summary: summaryKey ? cleanValue(datas[summaryKey]?.[i]) : "",
        salary: salaryKey ? cleanValue(datas[salaryKey]?.[i]) : "",
        noticePeriod: noticePeriodKey ? cleanValue(datas[noticePeriodKey]?.[i]) : "",
        skills: skillsKey ? cleanValue(datas[skillsKey]?.[i]) : "",
        experience: experienceKey ? cleanValue(datas[experienceKey]?.[i]) : "",
        // aiAssessment: aiAssessmentKey ? String(datas[aiAssessmentKey][i] ?? "") : "",
        mustHaveRequirements: mustHaveKey ? cleanValue(datas[mustHaveKey]?.[i]) : "",
        dataStatus: finalStatusKey ? parseStatus(cleanValue(datas[finalStatusKey]?.[i])) : undefined,
      });
    }
    return list;
  }, [datas]);

  // Final Status per candidate: what was just picked here wins, then the status
  // that came with the n8n data, then whatever Supabase has saved.
  const allStatuses = useMemo(() => {
    const map: Record<string, SelectionStatus> = {};
    for (const c of candidates) {
      const status = localStatuses[c.id] ?? c.dataStatus ?? statuses[c.id];
      if (status) map[c.id] = status;
    }
    return map;
  }, [candidates, statuses, localStatuses]);

  useEffect(() => {
    const measure = () => {
      if (mainScrollRef.current) setTableScrollWidth(mainScrollRef.current.scrollWidth);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [candidates]);

  const handleMainScroll = () => {
    if (isSyncingScroll.current) { isSyncingScroll.current = false; return; }
    if (mainScrollRef.current && topScrollRef.current) {
      isSyncingScroll.current = true;
      topScrollRef.current.scrollLeft = mainScrollRef.current.scrollLeft;
    }
  };

  const handleTopScroll = () => {
    if (isSyncingScroll.current) { isSyncingScroll.current = false; return; }
    if (mainScrollRef.current && topScrollRef.current) {
      isSyncingScroll.current = true;
      mainScrollRef.current.scrollLeft = topScrollRef.current.scrollLeft;
    }
  };

  /* ---------------- total = average of CV and interview score ---------------- */
  const totalOf = useCallback(
    (candidate: Candidate): number | null => {
      const interview = interviewScores[candidate.id];
      if (interview === undefined) return null;
      return (candidate.cvScore + interview) / 2;
    },
    [interviewScores]
  );

  const rankedRows = useMemo(() => {
    const dir = sortOrder === "desc" ? 1 : -1;

    const withTotals = candidates.map((candidate) => ({
      candidate,
      interview: interviewScores[candidate.id] ?? null,
      total: totalOf(candidate),
    }));

    // Minimum score: a row is shown when its CV score is greater than or equal
    // to the number in the box (interview score and total are not used here).
    const ranked = withTotals
      .filter((t) => t.candidate.cvScore >= minScore)
      .sort((a, b) => {
        if (sortKey === "name") {
          return (
            a.candidate.name.localeCompare(b.candidate.name) *
            (sortOrder === "desc" ? -1 : 1)
          );
        }
        const pick = (row: typeof a) =>
          sortKey === "cvScore"
            ? row.candidate.cvScore
            : sortKey === "interviewScore"
              ? row.interview ?? -1
              : row.total ?? -1;
        const primary = (pick(b) - pick(a)) * dir;
        if (primary !== 0) return primary;
        return a.candidate.name.localeCompare(b.candidate.name);
      })
      .map((row, index) => ({ ...row, rank: index + 1 }));

    const query = search.trim().toLowerCase();
    if (!query) return ranked;

    return ranked.filter(
      ({ candidate }) =>
        candidate.name.toLowerCase().includes(query) ||
        candidate.role.toLowerCase().includes(query)
    );
  }, [candidates, interviewScores, minScore, search, sortKey, sortOrder, totalOf]);

  // Why some rows are not in the table: low CV score, or no name in the data (those rows are skipped)
  const hiddenInfo = useMemo(() => {
    const firstCol = datas ? Object.values(datas)[0] : undefined;
    const rawRows = Array.isArray(firstCol) ? firstCol.length : 0;
    return {
      rawRows,
      noName: Math.max(0, rawRows - candidates.length),
      lowScore: candidates.filter((c) => c.cvScore < minScore),
    };
  }, [datas, candidates, minScore]);

  // DEBUG: shows in the browser console why each candidate is or is not in the table
  useEffect(() => {
    if (!datas) return;
    const firstCol = Object.values(datas)[0];
    console.log(
      "[ranking debug] min score:", minScore,
      "| rows from n8n (after the filter chips):", Array.isArray(firstCol) ? firstCol.length : 0,
      "| columns:", Object.keys(datas)
    );
    console.table(
      candidates.map((c) => ({
        name: c.name,
        role: c.role,
        cvScore: c.cvScore,
        passesMinScore: c.cvScore >= minScore,
        shown: rankedRows.some((r) => r.candidate.id === c.id),
      }))
    );
  }, [datas, candidates, rankedRows, minScore]);

  const detailCandidate = candidates.find((c) => c.id === detailForId) ?? null;
  const detailInterview = detailCandidate ? interviewScores[detailCandidate.id] ?? null : null;
  const detailTotal = detailCandidate ? totalOf(detailCandidate) : null;

  const confirmedCount = useMemo(
    () => Object.values(allStatuses).filter((s) => s === "selected" || s === "hired").length,
    [allStatuses]
  );

  /* ---------------- score modal ---------------- */
  function openScoreModal(candidate: Candidate) {
    setScoreFor(candidate);
    setScoreDraft((evals[candidate.id]?.breakdown as Breakdown) ?? EMPTY_BREAKDOWN);
  }

  function draftTotal(draft: Breakdown): number {
    return CRITERIA.reduce((sum, c) => {
      const raw = Number(draft[c.key]);
      const safe = Number.isFinite(raw) ? Math.max(0, Math.min(c.max, raw)) : 0;
      return sum + safe;
    }, 0);
  }

  async function submitScore() {
    if (!scoreFor) return;
    const total = draftTotal(scoreDraft);
    const ok = await saveEvaluation(scoreFor.id, {
      candidate_name: scoreFor.name,
      job_title: scoreFor.role,
      interview_score: total,
      breakdown: scoreDraft,
      mail_sent: false,
    });
    if (!ok) setToast("Score shown locally but not saved. Check the Supabase connection.");
    setScoreFor(null);
    setScoreDraft(EMPTY_BREAKDOWN);
  }

  /* ---------------- feedback modal ---------------- */
  function openFeedback(candidate: Candidate, mode: "view" | "edit") {
    setFeedbackFor(candidate);
    setFeedbackDraft(feedbacks[candidate.id] ?? "");
    setFeedbackMode(mode);
  }

  async function saveFeedback() {
    if (!feedbackFor) return;
    const ok = await saveEvaluation(feedbackFor.id, {
      candidate_name: feedbackFor.name,
      job_title: feedbackFor.role,
      feedback: feedbackDraft.trim(),
    });
    if (!ok) setToast("Note shown locally but not saved. Check the Supabase connection.");
    setFeedbackFor(null);
    setFeedbackDraft("");
  }

  /* ---------------- status ---------------- */
  async function changeStatus(candidate: Candidate, status: SelectionStatus) {
    setStatusOpenFor(null);
    setLocalStatuses((prev) => ({ ...prev, [candidate.id]: status }));
    // keeps the chosen status on screen (and saves it to Supabase when that table is available)
    await saveEvaluation(candidate.id, {
      candidate_name: candidate.name,
      job_title: candidate.role,
      status,
      mail_sent: false,
    });

    // send the login user's uuid + email, the chosen status and the candidate to n8n
    try {
      const params = new URLSearchParams({
        uuid: authInfo?.uuid ?? "",
        email: authInfo?.email ?? "",
        StatusForShortListed: status,
        candidateEmail: candidate.email ?? "",
        candidateName: candidate.name ?? "",
      });
      console.log("[status webhook] sending:", `${STATUS_WEBHOOK_URL}?${params.toString()}`);
      const res = await fetch(`${STATUS_WEBHOOK_URL}?${params.toString()}`, { method: "GET" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch {
      setToast(`Status saved, but could not send it to the webhook for ${candidate.name}.`);
    }
  }

  /* ---------------- mail ---------------- */
  async function sendConfirmationMail(candidate: Candidate) {
    setSendingMail(candidate.id);

    // login user's uuid + email, the status shown in the dropdown, and who the mail is for
    const params = new URLSearchParams({
      uuid: authInfo?.uuid ?? "",
      email: authInfo?.email ?? "",
      StatusForShortListed: allStatuses[candidate.id] ?? "pending",
      candidateEmail: candidate.email ?? "",
      candidateName: candidate.name ?? "",
      jobTitle: candidate.role ?? "",
    });

    try {
      console.log("[confirmation mail] sending:", `${CONFIRMATION_MAIL_URL}?${params.toString()}`);
      const res = await fetch(`${CONFIRMATION_MAIL_URL}?${params.toString()}`, { method: "GET" });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      let ok = true;
      try {
        const data = await res.json();
        const flag = String(data?.status ?? data?.result ?? data?.message ?? "").toLowerCase();
        if (flag) ok = ["success", "sent", "ok", "true", "200"].includes(flag);
        else if (typeof data?.success === "boolean") ok = data.success;
      } catch {
        // empty or non-JSON body: a 2xx is good enough
      }

      if (!ok) throw new Error("Webhook reported a failure");

      await saveEvaluation(candidate.id, {
        candidate_name: candidate.name,
        job_title: candidate.role,
        mail_sent: true,
      });
      setToast(`Confirmation mail sent to ${candidate.name}.`);
    } catch {
      setToast(`Could not send the mail to ${candidate.name}. Check the webhook.`);
    } finally {
      setSendingMail(null);
    }
  }

  function finalizeSelection() {
    if (confirmedCount === 0) {
      setToast("Set at least one candidate to Selected or To Be Hired before sending offers.");
      return;
    }
    setToast(`Offers sent to ${confirmedCount} candidate${confirmedCount > 1 ? "s" : ""}.`);
  }

  return (
    <NavAndSidebar user={user} sidebarHeight="h-screen">
      {/* search box + "+" column filters; also loads and filters the data */}
      <div className="mb-4">
        {authInfo ? (
          <TableComponent
            title="Candidates"
            headerOnly
            defaultFilters={[
              {
                column: "Job Title",
                value: ["Ai Automation Engineer", "AI Agent Specialist", "Senior Officer", "AI Engineer"],
              },
            ]}
            cols={[]}
            baseUrl={CANDIDATE_DATA_URL}
            userId={authInfo.uuid}
            extraParams={{ uuid: authInfo.uuid, email: authInfo.email }}
            noCache
            onData={setDatas}
            debug={false}
            dataBaseId="candidate"
          >
            <></>
          </TableComponent>
        ) : (
          authChecked && (
            <p className="text-sm text-red-600">
              You are not logged in. <Link href="/pages/login" className="underline">Sign in</Link> to load candidates.
            </p>
          )
        )}
      </div>

      <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        {/* Card header: threshold + search + sort */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-base font-medium text-slate-800">
              Final review of top candidates with scores &gt;=
            </p>
            <div className="flex items-center gap-1">
              <input
                type="number"
                min={0}
                max={100}
                value={minScoreInput}
                onChange={(e) => setMinScoreInput(e.target.value)}
                className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-base font-semibold text-slate-800 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                aria-label="Minimum total score"
              />
              <span className="text-base font-medium text-slate-800"></span>
            </div>
          </div>

          <div className="flex items-center gap-2">


            <div className="relative">
              <button
                type="button"
                onClick={() => setSortOpen((open) => !open)}
                className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50"
                aria-label="Sort options"
              >
                <SortIcon />
              </button>

              {sortOpen ? (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setSortOpen(false)} aria-hidden="true" />
                  <div className="absolute right-0 z-20 mt-2 w-48 rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
                    {(
                      [
                        { key: "totalScore", label: "Total score" },
                        { key: "cvScore", label: "CV score" },
                        { key: "interviewScore", label: "Interview score" },
                        { key: "name", label: "Candidate name" },
                      ] as { key: SortKey; label: string }[]
                    ).map((option) => (
                      <button
                        key={option.key}
                        type="button"
                        onClick={() => {
                          setSortKey(option.key);
                          setSortOpen(false);
                        }}
                        className={[
                          "block w-full rounded-md px-3 py-2 text-left text-sm",
                          sortKey === option.key
                            ? "bg-teal-50 font-medium text-teal-700"
                            : "text-slate-600 hover:bg-slate-50",
                        ].join(" ")}
                      >
                        Sort by {option.label}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>

        {/* Table */}
        <style jsx>{`
  .no-native-scrollbar::-webkit-scrollbar {
    display: none;
  }
  .no-native-scrollbar {
    scrollbar-width: none;
    -ms-overflow-style: none;
  }
`}</style>
        <div className="relative mt-4">
          {(hiddenInfo.noName > 0 || hiddenInfo.lowScore.length > 0) && (
            <p className="mb-2 text-xs text-slate-500">
              Showing {rankedRows.length} of {hiddenInfo.rawRows} rows from n8n.
              {hiddenInfo.lowScore.length > 0 && (
                <>
                  {" "}Hidden by the score box (CV score below {minScore}):{" "}
                  {hiddenInfo.lowScore.map((c) => `${c.name} (${c.cvScore})`).join(", ")}.
                </>
              )}
              {hiddenInfo.noName > 0 && (
                <> {hiddenInfo.noName} row{hiddenInfo.noName > 1 ? "s" : ""} skipped because the name is empty.</>
              )}
            </p>
          )}
          <div
            ref={mainScrollRef}
            onScroll={handleMainScroll}
            className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm no-native-scrollbar"
          >
            <table className="w-full text-left border-collapse table-fixed min-w-[1400px]">
              <colgroup>
                <col style={{ width: "4%" }} />
                {COLUMNS.map((col) => (
                  <col key={col.key} style={{ width: col.width }} />
                ))}
                <col style={{ width: "7%" }} />
                <col style={{ width: "8%" }} />
                <col style={{ width: "7%" }} />
                <col style={{ width: "10%" }} />
                <col style={{ width: "10%" }} />
                <col style={{ width: "11%" }} />
                <col style={{ width: "12%" }} />
              </colgroup>

              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-3.5 align-middle">Rank</th>
                  {COLUMNS.map((col) => (
                    <th key={col.key} className="px-3 py-3.5 align-middle">
                      {col.label}
                    </th>
                  ))}
                  <th className="px-3 py-3.5 align-middle">CV Score (%)</th>
                  <th className="px-3 py-3.5 align-middle">Interview Score (100)</th>
                  <th className="px-3 py-3.5 align-middle">Total Score</th>
                  <th className="px-3 py-3.5 align-middle">AI Recommendation</th>
                  <th className="px-3 py-3.5 align-middle">Final Status</th>
                  <th className="px-3 py-3.5 align-middle">Feedback</th>
                  <th className="px-3 py-3.5 align-middle">Confirmation Mail</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100 text-sm [&>tr]:transition-colors">
                {rankedRows.length === 0 ? (
                  <tr>
                    <td colSpan={COLUMNS.length + 7} className="px-3 py-10 text-center text-slate-500">
                      {datas === null || evalsLoading
                        ? "Loading candidates…"
                        : `No candidate reached ${minScore}. Lower the score to see more people.`}
                    </td>
                  </tr>
                ) : (
                  rankedRows.map(({ candidate, interview, total, rank }) => {
                    const chosen = allStatuses[candidate.id];
                    const isRecommended = total !== null && total >= minScore;
                    const recommendation = getAiRecommendation(
                      candidate.cvScore,
                      interview,
                      total,
                      parseMustHave(candidate.mustHaveRequirements)
                    );
                    const rowTone =
                      chosen === "not_selected"
                        ? "bg-rose-50"
                        : chosen === "hired"
                          ? "bg-violet-50"
                          : chosen === "selected"
                            ? "bg-sky-50"
                            : isRecommended
                              ? "bg-emerald-50/50"
                              : "bg-white hover:bg-slate-50/70";

                    return (
                      <tr key={candidate.id} className={rowTone}>
                        <td className="px-3 py-4 align-middle">
                          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-slate-800 text-xs font-semibold text-white">
                            {rank}
                          </span>
                        </td>

                        {/* Render dynamic columns from COLUMNS */}
                        {COLUMNS.map((col) => {
                          const isExpanded = expandedRows.has(`${candidate.id}-${col.key}`);
                          const toggleExpand = () => {
                            const key = `${candidate.id}-${col.key}`;
                            setExpandedRows((prev) => {
                              const newSet = new Set(prev);
                              if (newSet.has(key)) newSet.delete(key);
                              else newSet.add(key);
                              return newSet;
                            });
                          };
                          let cellContent: any = NOT_AVAILABLE;
                          switch (col.key) {
                            case "fullname":
                              cellContent = (
                                <button
                                  type="button"
                                  onClick={() => setDetailForId(candidate.id)}
                                  className="text-left font-medium text-slate-800 hover:text-teal-700 hover:underline"
                                >
                                  {candidate.name}
                                </button>
                              );
                              break;
                            case "formtitle":
                              cellContent = candidate.role;
                              break;
                            case "email":
                              cellContent = candidate.email;
                              break;
                            case "phoneno":
                              cellContent = candidate.phone || NOT_AVAILABLE;
                              break;
                            case "cvlink":
                              cellContent = candidate.cvLink ? (
                                <a href={candidate.cvLink} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline text-xs">
                                  View CV
                                </a>
                              ) : (NOT_AVAILABLE);
                              break;
                            case "atsscore":
                              cellContent = `${candidate.cvScore}%`;
                              break;
                            case "aiconfidencelevel":
                              cellContent = candidate.aiConfidenceLevel || NOT_AVAILABLE;
                              break;
                            case "strengths":
                              cellContent = <ExpandableTextCell text={candidate.strengths || NOT_AVAILABLE} isExpanded={isExpanded} onToggle={toggleExpand} />;
                              break;
                            case "gaprisk":
                              cellContent = <ExpandableTextCell text={candidate.gapRisk || NOT_AVAILABLE} isExpanded={isExpanded} onToggle={toggleExpand} />;
                              break;
                            case "summarycomment":
                              cellContent = <ExpandableTextCell text={candidate.summary || NOT_AVAILABLE} isExpanded={isExpanded} onToggle={toggleExpand} />;
                              break;
                            case "salary":
                              cellContent = candidate.salary || NOT_AVAILABLE;
                              break;
                            case "noticeperiod":
                              cellContent = candidate.noticePeriod || NOT_AVAILABLE;
                              break;
                            case "skills":
                              cellContent = <ExpandableTextCell text={candidate.skills || NOT_AVAILABLE} isExpanded={isExpanded} onToggle={toggleExpand} />;
                              break;
                            case "experience":
                              cellContent = <ExpandableTextCell text={candidate.experience || NOT_AVAILABLE} isExpanded={isExpanded} onToggle={toggleExpand} />;
                              break;
                            // case "aiassesment":
                            //   cellContent = <ExpandableTextCell text={candidate.aiAssessment || "—"} isExpanded={isExpanded} onToggle={toggleExpand} />;
                            //   break;
                            case "musthaverequirements":
                              cellContent = <ExpandableTextCell text={candidate.mustHaveRequirements || NOT_AVAILABLE} isExpanded={isExpanded} onToggle={toggleExpand} />;
                              break;
                          }
                          return (
                            <td key={col.key} className="px-3 py-4 text-slate-700 text-xs font-medium align-middle">
                              {cellContent}
                            </td>
                          );
                        })}

                        <td className="px-3 py-4 align-middle">
                          <CvScoreBar value={candidate.cvScore} />
                        </td>

                        {/* ---- Interview score: pen only, then score + pen ---- */}
                        <td className="px-3 py-4 align-middle">
                          <InterviewScoreCell
                            value={interview}
                            onEdit={() => openScoreModal(candidate)}
                          />
                        </td>

                        <td className="px-3 py-4 align-middle">
                          <TotalScoreCell value={total} />
                        </td>

                        <td className="px-3 py-4 align-middle">
                          <RecommendationBadge {...recommendation} />
                        </td>

                        {/* ---- Final status dropdown ---- */}
                        <td className="px-3 py-4 align-middle">
                          <div className="relative">
                            <button
                              type="button"
                              onClick={(e) => {
                                const r = e.currentTarget.getBoundingClientRect();
                                const MENU_H = 180;
                                const openUp = r.bottom + MENU_H > window.innerHeight && r.top > MENU_H;
                                setStatusMenuPos({
                                  top: openUp ? r.top - 8 - MENU_H + 16 : r.bottom + 8,
                                  left: r.left,
                                });
                                setStatusOpenFor((open) =>
                                  open === candidate.id ? null : candidate.id
                                );
                              }}
                              className={[
                                "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold",
                                chosen === "pending"
                                  ? "bg-slate-100 text-slate-500 ring-1 ring-slate-300"
                                  : chosen === "selected"
                                  ? "bg-sky-500 text-white"
                                  : chosen === "not_selected"
                                    ? "bg-rose-100 text-rose-600 ring-1 ring-rose-300"
                                    : chosen === "hired"
                                      ? "bg-violet-600 text-white"
                                      : recommendation.verdict === "Do Not Hire"
                                        ? "bg-rose-100 text-rose-600 ring-1 ring-rose-300"
                                        : recommendation.verdict === "Hire"
                                          ? "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-300"
                                          : "bg-slate-100 text-slate-500 ring-1 ring-slate-300",
                              ].join(" ")}
                            >
                              {chosen
                                ? STATUS_OPTIONS.find((o) => o.value === chosen)?.label
                                : recommendation.verdict === "Do Not Hire"
                                  ? "Not Selected"
                                  : recommendation.verdict === "Hire"
                                    ? "Recommended"
                                    : "Pending"}
                              <ChevronIcon />
                            </button>

                            {statusOpenFor === candidate.id ? (
                              <>
                                <div
                                  className="fixed inset-0 z-40"
                                  onClick={() => setStatusOpenFor(null)}
                                  aria-hidden="true"
                                />
                                <div
                                  className="fixed z-50 w-40 rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
                                  style={{ top: statusMenuPos?.top ?? 0, left: statusMenuPos?.left ?? 0 }}
                                >
                                  {STATUS_OPTIONS.map((option) => (
                                    <button
                                      key={option.value}
                                      type="button"
                                      onClick={() => changeStatus(candidate, option.value)}
                                      className={[
                                        "block w-full rounded-md px-3 py-2 text-left text-sm",
                                        chosen === option.value
                                          ? "bg-teal-50 font-medium text-teal-700"
                                          : "text-slate-600 hover:bg-slate-50",
                                      ].join(" ")}
                                    >
                                      {option.label}
                                    </button>
                                  ))}
                                </div>
                              </>
                            ) : null}
                          </div>
                        </td>

                        {/* ---- Feedback ---- */}
                        <td className="px-3 py-4 align-middle">
                          {feedbacks[candidate.id] ? (
                            <button
                              type="button"
                              onClick={() => openFeedback(candidate, "view")}
                              className="whitespace-nowrap rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-600"
                            >
                              View Feedback
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openFeedback(candidate, "edit")}
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                            >
                              <EditIcon />
                              Add Feedback
                            </button>
                          )}
                        </td>

                        {/* ---- Send confirmation mail ---- */}
                        <td className="px-3 py-4 align-middle">
                          <div className="group/gear flex items-center gap-2">
                          {/* gear: opens Settings on the email template this button uses */}
                          <Link
                            href={`/pages/setting?tab=user&focus=${
                              chosen === "hired"
                                ? "templateHired"
                                : chosen === "not_selected" ||
                                    chosen === "pending" ||
                                    (!chosen && recommendation.verdict === "Do Not Hire")
                                  ? "templateNotSelected"
                                  : "templateSelected"
                            }`}
                            aria-label="Edit this email template in Settings"
                            title="Edit this email template in Settings"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-indigo-600 focus-visible:opacity-100 group-hover/gear:opacity-100"
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
                              strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">
                              <circle cx="12" cy="12" r="3" />
                              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                            </svg>
                          </Link>
                          <button
                            type="button"
                            onClick={() => sendConfirmationMail(candidate)}
                            disabled={sendingMail === candidate.id || sentMails[candidate.id]}
                            className={[
                              "inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold",
                              sentMails[candidate.id]
                                ? "bg-slate-200 text-slate-600 cursor-default"
                                : [
                                    // same colours as the Final Status pill in this row
                                    chosen === "pending"
                                      ? "bg-slate-100 text-slate-500 ring-1 ring-slate-300 hover:bg-slate-200"
                                      : chosen === "selected"
                                        ? "bg-sky-500 text-white hover:bg-sky-600"
                                        : chosen === "not_selected"
                                          ? "bg-rose-100 text-rose-600 ring-1 ring-rose-300 hover:bg-rose-200"
                                          : chosen === "hired"
                                            ? "bg-violet-600 text-white hover:bg-violet-700"
                                            : recommendation.verdict === "Do Not Hire"
                                              ? "bg-rose-100 text-rose-600 ring-1 ring-rose-300 hover:bg-rose-200"
                                              : recommendation.verdict === "Hire"
                                                ? "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-300 hover:bg-emerald-200"
                                                : "bg-slate-100 text-slate-500 ring-1 ring-slate-300 hover:bg-slate-200",
                                    "disabled:opacity-60",
                                  ].join(" "),
                            ].join(" ")}
                          >
                            <MailIcon />
                            {sentMails[candidate.id]
                              ? "Confirmation Sent"
                              : sendingMail === candidate.id
                                ? "Sending…"
                                : chosen === "selected"
                                  ? "Send Selection Mail"
                                  : chosen === "not_selected" || chosen === "pending"
                                    ? "Send Rejection Mail"
                                    : chosen === "hired"
                                      ? "Send Offer Mail"
                                      : !chosen && recommendation.verdict === "Do Not Hire"
                                        ? "Send Rejection Mail"
                                        : !chosen && recommendation.verdict === "Hire"
                                          ? "Send Selection Mail"
                                          : "Send Rejection Mail"}
                          </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div
            ref={topScrollRef}
            onScroll={handleTopScroll}
            className="sticky bottom-0 z-20 overflow-x-auto overflow-y-hidden bg-white"
            style={{ height: "14px" }}
          >
            <div style={{ width: tableScrollWidth, height: "1px" }} />
          </div>
        </div>

        {/* Card footer */}
        <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        </div>

        {toast ? (
          <p className="mt-3 rounded-lg bg-slate-100 px-4 py-2 text-sm text-slate-700">{toast}</p>
        ) : null}
      </div>

      {/* ---------------- Interview score modal ---------------- */}
      {scoreFor ? (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">
              Interview score for {scoreFor.name}
            </h2>
            <p className="mt-1 text-sm text-slate-400/70">
              Enter scores to calculate the candidate&apos;s overall interview score.
            </p>

            <div className="mt-4 space-y-3">
              {CRITERIA.map((criterion) => (
                <div key={criterion.key} className="flex items-center justify-between gap-3">
                  <label htmlFor={`score-${criterion.key}`} className="text-sm text-slate-700">
                    {criterion.label}
                    <span className="ml-1 text-xs text-slate-400">/ {criterion.max}</span>
                  </label>
                  <input
                    id={`score-${criterion.key}`}
                    type="number"
                    min={0}
                    max={criterion.max}
                    value={scoreDraft[criterion.key]}
                    onChange={(e) =>
                      setScoreDraft((prev) => ({ ...prev, [criterion.key]: e.target.value }))
                    }
                    placeholder="0"
                    className="w-20 shrink-0 rounded-lg border border-slate-300 px-2 py-1 text-sm text-slate-800 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
                  />
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
              <span className="text-sm text-slate-500">Overall interview score</span>
              <span className="text-base font-semibold text-slate-800">
                {draftTotal(scoreDraft)} / 100
              </span>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setScoreFor(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitScore}
                className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
              >
                Submit
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------------- Feedback modal ---------------- */}
      {feedbackFor ? (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">
              Feedback for {feedbackFor.name}
            </h2>
            <p className="mt-1 text-sm text-slate-400/70">{feedbackFor.role}</p>

            {feedbackMode === "view" ? (
              <p className="mt-4 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                {feedbacks[feedbackFor.id]}
              </p>
            ) : (
              <textarea
                value={feedbackDraft}
                onChange={(e) => setFeedbackDraft(e.target.value)}
                rows={5}
                placeholder="What stood out in the interview?"
                className="mt-4 w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-700 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100"
              />
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFeedbackFor(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
              {feedbackMode === "view" ? (
                <button
                  type="button"
                  onClick={() => setFeedbackMode("edit")}
                  className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-900"
                >
                  Edit
                </button>
              ) : (
                <button
                  type="button"
                  onClick={saveFeedback}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
                >
                  Save note
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}
      {/* ---------------- Candidate detail modal ---------------- */}
      {detailCandidate ? (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 shrink-0">
              <h2 className="text-lg font-semibold text-slate-900">Candidate Details</h2>
              <button
                type="button"
                onClick={() => setDetailForId(null)}
                className="rounded-md px-2 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 text-sm space-y-3">
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Candidate Name:</span>
                <span className="text-slate-600 break-words">{detailCandidate.name}</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Job Title:</span>
                <span className="text-slate-600 break-words">{detailCandidate.role}</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Email:</span>
                <span className="text-slate-600 break-words">{detailCandidate.email || NOT_AVAILABLE}</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Phone No:</span>
                <span className="text-slate-600 break-words">{detailCandidate.phone || NOT_AVAILABLE}</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">CV Link:</span>
                {detailCandidate.cvLink ? (
                  <a href={detailCandidate.cvLink} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline break-words">
                    View CV
                  </a>
                ) : (
                  <span className="text-slate-600">NOT_AVAILABLE</span>
                )}
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">ATS / CV Score:</span>
                <span className="text-slate-600">{detailCandidate.cvScore}%</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">AI Confidence Level:</span>
                <span className="text-slate-600 break-words">
                  {detailCandidate.aiConfidenceLevel || NOT_AVAILABLE}
                </span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Strengths:</span>
                <span className="text-slate-600 whitespace-pre-wrap break-words">{detailCandidate.strengths || NOT_AVAILABLE}</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Potential Gap and Risk:</span>
                <span className="text-slate-600 whitespace-pre-wrap break-words">{detailCandidate.gapRisk || NOT_AVAILABLE}</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Summary:</span>
                <span className="text-slate-600 whitespace-pre-wrap break-words">{detailCandidate.summary || NOT_AVAILABLE}</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Expected Salary:</span>
                <span className="text-slate-600 break-words">{detailCandidate.salary || NOT_AVAILABLE}</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Notice Period:</span>
                <span className="text-slate-600 break-words">{detailCandidate.noticePeriod || NOT_AVAILABLE}</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Skills:</span>
                <span className="text-slate-600 whitespace-pre-wrap break-words">{detailCandidate.skills || NOT_AVAILABLE}</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Experience:</span>
                <span className="text-slate-600 whitespace-pre-wrap break-words">{detailCandidate.experience || NOT_AVAILABLE}</span>
              </div>
              {/* <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">AI Assessment:</span>
                <span className="text-slate-600 whitespace-pre-wrap break-words">{detailCandidate.aiAssessment || "—"}</span>
              </div> */}
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Interview Score:</span>
                <span className="text-slate-600">{detailInterview !== null ? detailInterview : ""}</span>
              </div>
              <div className="flex gap-2">
                <span className="font-bold text-slate-800 shrink-0">Total Score:</span>
                <span className="text-slate-600">{detailTotal !== null ? detailTotal.toFixed(1) : ""}</span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </NavAndSidebar>
  );
}