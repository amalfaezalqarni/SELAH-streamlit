import type { Speaker, SpeakerRole } from "@workspace/db";

/**
 * Works out who is the customer from what each person says. Who speaks first
 * is never used. Without clear evidence the role stays "unknown", and a person
 * can set it.
 */

type Cue = { pattern: RegExp; weight: number; meaning: string };

/** Arabic letters are written in many ways, also by speech recognition. */
export function normalizeArabic(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ");
}

// Patterns are matched against normalised text: ا for أ/إ, ي for ى, ه for ة.
const EMPLOYEE_CUES: Cue[] = [
  {
    pattern:
      /(كيف|شلون|بايش|ايش|وش) (اقدر |ممكن |نقدر )?(اخدمك|اخدم حضرتك|اساعدك|نخدمك|نساعدك)|how (can|may) i help/,
    weight: 4,
    meaning: "offers help",
  },
  {
    pattern:
      /(معك|معاك|معكم) \S+( \S+)? من |(خدمه العملاء|الدعم الفني) (معك|معاك|معكم)|this is \w+ from/,
    weight: 3,
    meaning: "introduces themselves from the company",
  },
  {
    pattern:
      /شكرا? ?(لك |لكم )?(لاتصالك|لتواصلك|علي اتصالك|علي تواصلك)|thank you for (calling|contacting)/,
    weight: 4,
    meaning: "thanks the caller for calling",
  },
  {
    pattern:
      /(اعطيني|عطني|زودني|ممكن|تفضل|فضلا|اديني) (لو سمحت )?(ب)?(رقم (الهويه|الحساب|الطلب|الجوال|العميل|العضويه|البلاغ)|اسمك)|(your|the) (account|order) number/,
    weight: 3,
    meaning: "asks for customer details",
  },
  {
    pattern:
      /(رفعت|ارفع|برفع|راح ارفع|حارفع|سجلت|تم تسجيل|تم رفع) (لك |لكم )?(بلاغ|تذكره|طلب|شكوي)|تم تفعيل|راح (نرجع|نحول|يتواصل معك)/,
    weight: 3,
    meaning: "handles the case for the company",
  },
  {
    pattern:
      /(تحتاج|في|فيه|عندك) (اي )?(خدمه|استفسار) (ثانيه|اخري|ثاني|اخر)|(اي )?(خدمه|استفسار) (ثانيه|اخري|ثاني|اخر)( .{0,12})?(اقدر|تحتاج)|anything else i can/,
    weight: 3,
    meaning: "asks whether anything else is needed",
  },
  {
    pattern: /(نعتذر|اعتذر) (منك|لك|لكم|منكم)|we apologi[sz]e/,
    weight: 2,
    meaning: "apologises to the caller",
  },
  {
    pattern: /(لحظه|لحظات|دقيقه|ثواني) (اشيك|اتاكد|اتحقق|اراجع|وانا اشيك)/,
    weight: 2,
    meaning: "checks the system",
  },
];

const CUSTOMER_CUES: Cue[] = [
  {
    pattern: /(عندي|عندنا|واجهتني|صارت لي) (مشكله|شكوي|عطل)|i have a problem/,
    weight: 3,
    meaning: "reports a problem of their own",
  },
  {
    pattern:
      /(ابغي|ابغا|ابي|ودي|اريد|عايز|حاب|بغيت) (اني )?(استفسر|اشتكي|الغي|ارجع|اسال|اقدم شكوي|استرجع|اعرف|احد يحل)|i want to (cancel|complain|ask)/,
    weight: 3,
    meaning: "makes a request to the company",
  },
  {
    pattern:
      /(كلمتكم|اتصلت (فيكم|عليكم|بكم)|اكلمكم|دقيت عليكم|تواصلت معكم|اتصل (فيكم|عليكم))|i called you/,
    weight: 4,
    meaning: "says they contacted the company before",
  },
  {
    pattern:
      /(خدمتكم|شركتكم|تطبيقكم|موقعكم|عندكم|موظفينكم|الموظف حقكم|منكم انتم)|your (service|company|app)/,
    weight: 2,
    meaning: "speaks about the company as someone else's",
  },
  {
    pattern:
      /(طلبي|فاتورتي|حسابي|اشتراكي|شحنتي|جهازي|بطاقتي|فلوسي|رحلتي|حجزي) |my (order|bill|account|subscription)/,
    weight: 2,
    meaning: "speaks about their own order or account",
  },
  {
    pattern:
      /(ما|لسه ما|للحين ما|مو راضي) ?(وصل|وصلني|وصلتني|اشتغل|يشتغل|انحلت|رجع|رجعت)/,
    weight: 2,
    meaning: "says something was not delivered or solved",
  },
];

/** At least one strong cue plus some support, or two medium cues. */
const MIN_SCORE = 4;

function match(text: string, cues: Cue[]) {
  const found = cues.filter((cue) => cue.pattern.test(text));
  return {
    score: found.reduce((sum, cue) => sum + cue.weight, 0),
    meanings: found.map((cue) => cue.meaning),
  };
}

export type SpeakerWords = { id: number; text: string; speechSec: number };

export function assignRoles(
  voices: SpeakerWords[],
  options: { agentSpeaker?: number | undefined } = {},
): Speaker[] {
  const total = voices.reduce((sum, voice) => sum + voice.speechSec, 0);
  const main = voices.filter((voice) => voice.speechSec >= total * 0.05);

  const speakers = voices.map((voice): Speaker => {
    const base = { id: voice.id, speechSec: voice.speechSec };
    if (options.agentSpeaker !== undefined && voices.length <= 2) {
      const role = voice.id === options.agentSpeaker ? "employee" : "customer";
      const evidence = ["The phone system records this side on this channel"];
      return { ...base, role, confidence: 1, evidence, source: "channel" };
    }
    // Spaces let patterns end at a word.
    const text = ` ${normalizeArabic(voice.text)} `;
    const employee = match(text, EMPLOYEE_CUES);
    const customer = match(text, CUSTOMER_CUES);
    const lead = employee.score - customer.score;
    let role: SpeakerRole = "unknown";
    if (Math.abs(lead) >= MIN_SCORE) role = lead > 0 ? "employee" : "customer";
    return {
      ...base,
      role,
      confidence:
        role === "unknown" ? 0 : Math.min(0.95, 0.5 + Math.abs(lead) * 0.06),
      evidence:
        role === "unknown"
          ? []
          : (role === "employee" ? employee : customer).meanings,
      source: "words",
    };
  });
  if (options.agentSpeaker !== undefined && voices.length <= 2) return speakers;

  // In a call between two people, knowing one side gives the other.
  if (main.length === 2) {
    const [a, b] = main.map((voice) =>
      speakers.find((speaker) => speaker.id === voice.id)!,
    ) as [Speaker, Speaker];
    if (a.role !== "unknown" && a.role === b.role) {
      // Both can't have the same role, so the evidence contradicts itself.
      for (const speaker of [a, b]) {
        Object.assign(speaker, {
          role: "unknown",
          confidence: 0,
          evidence: [],
        });
      }
    }
    for (const [known, other] of [
      [a, b],
      [b, a],
    ] as const) {
      if (known.role === "unknown" || other.role !== "unknown") continue;
      other.role = known.role === "employee" ? "customer" : "employee";
      other.confidence = known.confidence * 0.8;
      other.evidence = [`The only other person is the ${known.role}`];
    }
  }
  return speakers;
}
