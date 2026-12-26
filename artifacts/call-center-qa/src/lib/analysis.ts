import type { Emotion, IssueCategory, Recording, Tone } from '@workspace/api-client-react';
import { bi, type Lang } from '@/components/shared';

const EMOTIONS_AR: Record<Emotion, string> = {
  Anger: 'غضب', Frustration: 'إحباط', Annoyance: 'انزعاج', Sadness: 'حزن', Disappointment: 'خيبة أمل',
  Anxiety: 'قلق', Fear: 'خوف', Confusion: 'حيرة', Dissatisfaction: 'عدم رضا', Happiness: 'سعادة',
  Satisfaction: 'رضا', Joy: 'فرح', Gratitude: 'امتنان', Relief: 'ارتياح', Neutrality: 'حياد',
};
export const EMOTIONS = Object.keys(EMOTIONS_AR) as Emotion[];
export const emotionName = (emotion: Emotion, lang: Lang) => bi(lang, emotion, EMOTIONS_AR[emotion]);

const POSITIVE: Emotion[] = ['Happiness', 'Satisfaction', 'Joy', 'Gratitude', 'Relief'];
const NEUTRAL: Emotion[] = ['Neutrality', 'Confusion'];
export const toneOf = (emotion: Emotion): Tone =>
  POSITIVE.includes(emotion) ? 'positive' : NEUTRAL.includes(emotion) ? 'neutral' : 'negative';
export const TONE_COLOR: Record<Tone, string> = { positive: '#36b878', neutral: '#7a8795', negative: '#e34d59' };
export const TONE_BADGE: Record<Tone, string> = { positive: 'green', neutral: 'gray', negative: 'red' };

const CATEGORIES: Record<IssueCategory, [string, string]> = {
  technical_fault: ['Technical fault', 'عطل فني'],
  billing: ['Billing', 'الفواتير'],
  delay: ['Delay', 'تأخير'],
  repeated_contact: ['Repeated contact', 'تكرار التواصل'],
  staff_behaviour: ['Staff behaviour', 'تعامل الموظف'],
  product_quality: ['Product quality', 'جودة المنتج'],
  cancellation_or_refund: ['Cancellation or refund', 'إلغاء أو استرداد'],
  information_request: ['Question', 'استفسار'],
  other: ['Other', 'أخرى'],
};
export const categoryName = (category: IssueCategory, lang: Lang) => bi(lang, ...CATEGORIES[category]);

export const formatTime = (seconds: number | null) => {
  const safe = Math.max(0, Math.floor(seconds ?? 0));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
};
export const formatDate = (iso: string, lang: Lang) =>
  new Date(iso).toLocaleString(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });

/** What a recording is waiting for or doing, in plain words. */
export function progressText(r: Recording, lang: Lang): { text: string; color: string } {
  if (r.status === 'Uploaded') return { text: bi(lang, 'Ready to start', 'جاهز للبدء'), color: 'orange' };
  if (r.status === 'Failed') return { text: bi(lang, 'Failed', 'فشل'), color: 'red' };
  if (r.status === 'Processed') {
    if (r.stage === 'done') return { text: bi(lang, 'Analysed', 'تم التحليل'), color: 'green' };
    if (r.stage === 'speakers') return { text: bi(lang, 'Choose the customer', 'حدد العميل'), color: 'orange' };
    return { text: bi(lang, 'Analysis stopped', 'توقف التحليل'), color: 'orange' };
  }
  const step = {
    transcribing: r.chunksTotal
      ? bi(lang, `Transcribing ${r.chunksDone} / ${r.chunksTotal}`, `تفريغ النص ${r.chunksDone} / ${r.chunksTotal}`)
      : bi(lang, 'Waiting or finding speakers', 'في الانتظار أو تحديد المتحدثين'),
    speakers: bi(lang, 'Identifying speakers', 'تحديد المتحدثين'),
    voice: bi(lang, 'Analysing the voice', 'تحليل الصوت'),
    text: bi(lang, 'Analysing the words', 'تحليل الكلمات'),
    report: bi(lang, 'Writing the report', 'كتابة التقرير'),
    done: bi(lang, 'Finishing', 'الإنهاء'),
  }[r.stage];
  return { text: step, color: 'blue' };
}

/** The server explains failures in English; the common ones are translated here. */
export function noteText(r: Recording, lang: Lang): string | null {
  if (r.status === 'Processed' && r.stage === 'speakers') {
    return bi(
      lang,
      'It is not clear from the conversation who the customer is. Choose the customer to continue with the emotion analysis.',
      'لم يتضح من المحادثة من هو العميل. حدد العميل لمتابعة تحليل المشاعر.',
    );
  }
  if (r.analysisNote?.startsWith('The voice was not analysed')) {
    return bi(lang, r.analysisNote, 'لم يتم تحليل الصوت، لذلك تعتمد المشاعر على الكلمات فقط.');
  }
  return r.errorMessage ?? r.analysisNote;
}
