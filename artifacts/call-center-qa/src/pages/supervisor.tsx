import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListRecordingsQueryKey,
  updateRecording,
  useGetAnalytics,
  useListUsers,
  type Emotion,
  type GetAnalyticsParams,
  type Recording,
  type RecordingChange,
} from '@workspace/api-client-react';
import { CircleAlert, Clock, Download, Headphones, Search, Users } from 'lucide-react';
import { Link } from 'wouter';
import { bi, Card, errorText, PageHead, serverText, t, type Lang } from '@/components/shared';
import { categoryName, emotionName, EMOTIONS, formatDate, formatTime, progressText, TONE_BADGE, TONE_COLOR, toneOf } from '@/lib/analysis';

const satisfactionColor = (value: number) => (value >= 60 ? '#36b878' : value < 40 ? '#e34d59' : '#d99632');
function Score({ value }: { value: number | null }) {
  return value === null ? <>–</> : <span className="score" style={{ color: satisfactionColor(value) }}>{value}</span>;
}

function EmotionBadge({ emotion, lang }: { emotion: Emotion; lang: Lang }) {
  return <span className={`badge ${TONE_BADGE[toneOf(emotion)]}`}>{emotionName(emotion, lang)}</span>;
}

function Bars({ rows }: { rows: { key: string; label: string; value: number; color: string }[] }) {
  const most = Math.max(...rows.map((row) => row.value), 1);
  return (
    <div className="card-body bar-list">
      {rows.map((row) => (
        <div className="bar-row" key={row.key}>
          <span>{row.label}</span>
          <div className="sentiment-track"><div className="sentiment-fill" style={{ width: `${(row.value / most) * 100}%`, background: row.color }} /></div>
          <b>{row.value}</b>
        </div>
      ))}
    </div>
  );
}

/** Whole days in the supervisor's own time zone. */
const dayStart = (value: string, addDays = 0) => {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year!, month! - 1, day! + addDays).toISOString();
};

export function SupervisorDashboard({ lang }: { lang: Lang }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [emotion, setEmotion] = useState('');
  const { data: users = [] } = useListUsers();
  const params: GetAnalyticsParams = {
    ...(from && { from: dayStart(from) }),
    ...(to && { to: dayStart(to, 1) }),
    ...(employeeId && { employeeId }),
    ...(emotion && { emotion: emotion as Emotion }),
  };
  const { data, isError } = useGetAnalytics(params, { query: { placeholderData: (old: unknown) => old as never, refetchInterval: 30_000 } });
  const clear = () => { setFrom(''); setTo(''); setEmployeeId(''); setEmotion(''); };

  const kpis = data && [
    { key: 'totalCalls', label: bi(lang, 'Analysed calls', 'المكالمات المحللة'), value: data.totalCalls, note: '', Icon: Headphones },
    { key: 'satisfaction', label: bi(lang, 'Satisfaction indicator', 'مؤشر الرضا'), value: data.satisfaction ?? '–', note: bi(lang, '0–100, 50 is neutral. Estimated.', '0–100، و50 محايد. تقديري.'), Icon: Users },
    { key: 'negative', label: bi(lang, 'Calls that ended badly', 'مكالمات انتهت بشكل سلبي'), value: data.negativeEndings, note: bi(lang, 'Indicator below 40', 'المؤشر أقل من 40'), Icon: CircleAlert },
    { key: 'time', label: bi(lang, 'Average length', 'متوسط المدة'), value: formatTime(data.totalCalls ? data.totalSeconds / data.totalCalls : 0), note: '', Icon: Clock },
  ];

  return (
    <>
      <PageHead title={t('dashboard', lang)} subtitle={bi(lang, 'Customer emotion and complaints across analysed calls', 'مشاعر العملاء وشكاواهم في المكالمات المحللة')} />
      <div className="toolbar" data-testid="dashboard-filters">
        <label className="filter">{bi(lang, 'From', 'من')}<input className="select" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} data-testid="input-filter-from" /></label>
        <label className="filter">{bi(lang, 'To', 'إلى')}<input className="select" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} data-testid="input-filter-to" /></label>
        <select className="select" aria-label={t('employee', lang)} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} data-testid="select-filter-employee">
          <option value="">{t('allAgents', lang)}</option>
          {users.filter((u) => u.role === 'employee').map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
        </select>
        <select className="select" aria-label={bi(lang, 'Emotion', 'الشعور')} value={emotion} onChange={(e) => setEmotion(e.target.value)} data-testid="select-filter-emotion">
          <option value="">{bi(lang, 'All emotions', 'كل المشاعر')}</option>
          {EMOTIONS.map((name) => <option key={name} value={name}>{emotionName(name, lang)}</option>)}
        </select>
        <button className="btn" onClick={clear}>{bi(lang, 'Clear filters', 'مسح التصفية')}</button>
      </div>
      {isError && <p className="form-error">{bi(lang, 'The statistics could not be loaded.', 'تعذر تحميل الإحصاءات.')}</p>}
      {data && kpis && (
        <>
          <div className="kpi-grid">
            {kpis.map(({ key, label, value, note, Icon }) => (
              <div className="card kpi" key={key} data-testid={`metric-${key}`}>
                <div className="kpi-label">{label}</div>
                <div className="kpi-value">{value}</div>
                <div className="kpi-note plain">{note}</div>
                <div className="kpi-icon"><Icon /></div>
              </div>
            ))}
          </div>
          {data.totalCalls === 0 ? (
            <Card><p className="empty">{bi(lang, 'No analysed calls match these filters.', 'لا توجد مكالمات محللة تطابق التصفية.')}</p></Card>
          ) : (
            <>
              <div className="insight-grid">
                <Card title={bi(lang, 'Customer emotions (sentences)', 'مشاعر العملاء (جمل)')}>
                  <Bars rows={data.emotions.map((e) => ({ key: e.emotion, label: emotionName(e.emotion, lang), value: e.sentences, color: TONE_COLOR[e.tone] }))} />
                </Card>
                <Card title={bi(lang, 'Frequent complaints (calls)', 'الشكاوى المتكررة (مكالمات)')}>
                  {data.complaints.length ? <Bars rows={data.complaints.map((c) => ({ key: c.category, label: categoryName(c.category, lang), value: c.calls, color: '#1672e8' }))} /> : <p className="empty">{bi(lang, 'No complaints found.', 'لا توجد شكاوى.')}</p>}
                </Card>
                <EmployeeTable lang={lang} employees={data.employees} />
              </div>
              <Card title={bi(lang, 'Call reports', 'تقارير المكالمات')}>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr>{[t('fileName', lang), t('dateTime', lang), t('agent', lang), bi(lang, 'Main issue', 'المشكلة الرئيسية'), bi(lang, 'Main emotion', 'الشعور الغالب'), bi(lang, 'Satisfaction', 'الرضا'), bi(lang, 'To review', 'للمراجعة')].map((h) => <th key={h}>{h}</th>)}</tr></thead>
                    <tbody>
                      {data.calls.map((call) => (
                        <tr key={call.id} data-testid={`row-analysed-${call.id}`}>
                          <td><Link className="id-link" href={`/calls/${call.id}`} dir="auto">{call.fileName}</Link></td>
                          <td>{formatDate(call.createdAt, lang)}</td>
                          <td>{call.employeeName ?? '–'}</td>
                          <td className="wrap-cell"><b>{categoryName(call.category, lang)}</b><br />{call.mainIssue[lang]}</td>
                          <td>{call.dominant ? <EmotionBadge emotion={call.dominant} lang={lang} /> : '–'}</td>
                          <td><Score value={call.satisfaction} /></td>
                          <td>{call.needsReview || '–'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </>
      )}
    </>
  );
}

type Stats = { id: string; name: string; calls: number; satisfaction: number | null; negativeEndings: number };
function EmployeeTable({ lang, employees }: { lang: Lang; employees: Stats[] }) {
  return (
    <Card title={bi(lang, 'By employee', 'حسب الموظف')}>
      {employees.length === 0 ? (
        <p className="empty">{bi(lang, 'No analysed call is linked to an employee yet.', 'لا توجد مكالمة محللة مرتبطة بموظف بعد.')}</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table compact">
            <thead><tr>{[t('name', lang), t('calls', lang), bi(lang, 'Satisfaction', 'الرضا'), bi(lang, 'Ended badly', 'انتهت سلبا')].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{employees.map((e) => <tr key={e.id}><td>{e.name}</td><td>{e.calls}</td><td><Score value={e.satisfaction} /></td><td>{e.negativeEndings}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function EmployeeStatsCard({ lang }: { lang: Lang }) {
  const { data } = useGetAnalytics();
  return (
    <>
      <PageHead title={t('agents', lang)} subtitle={bi(lang, 'How customers felt in each employee’s calls. This is not a rating of the employee.', 'مشاعر العملاء في مكالمات كل موظف. هذا ليس تقييما للموظف.')} />
      <EmployeeTable lang={lang} employees={data?.employees ?? []} />
    </>
  );
}

export function RecordingList({ lang, recordings, notify }: { lang: Lang; recordings: Recording[]; notify: (s: string) => void }) {
  const queryClient = useQueryClient();
  const { data: users = [] } = useListUsers();
  const [query, setQuery] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const employees = users.filter((u) => u.role === 'employee');
  const shown = recordings.filter((r) => r.fileName.toLowerCase().includes(query.toLowerCase()) && (!employeeId || r.employeeId === employeeId));

  const change = async (id: string, body: RecordingChange) => {
    try {
      await updateRecording(id, body);
    } catch (err) {
      notify(serverText(errorText(err, bi(lang, 'The change was not saved.', 'لم يتم حفظ التغيير.')), lang));
    }
    await queryClient.invalidateQueries({ queryKey: getListRecordingsQueryKey() });
  };

  return (
    <>
      <PageHead title={t('callLogs', lang)} subtitle={t('searchFilter', lang)} />
      <div className="toolbar">
        <label className="searchbox"><Search /><input placeholder={bi(lang, 'Search by file name...', 'ابحث باسم الملف...')} value={query} onChange={(e) => setQuery(e.target.value)} data-testid="input-recording-search" /></label>
        <select className="select" aria-label={t('employee', lang)} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
          <option value="">{t('allAgents', lang)}</option>
          {employees.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
        </select>
      </div>
      <Card>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr>{[t('fileName', lang), t('dateTime', lang), t('duration', lang), t('employee', lang), t('status', lang)].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>
              {shown.map((r) => {
                const state = progressText(r, lang);
                return (
                  <tr key={r.id} data-testid={`row-call-${r.id}`}>
                    <td><Link className="id-link" href={`/calls/${r.id}`} dir="auto">{r.fileName}</Link></td>
                    <td>{formatDate(r.createdAt, lang)}</td>
                    <td>{r.durationSec === null ? '–' : formatTime(r.durationSec)}</td>
                    <td>
                      <select className="select" aria-label={bi(lang, 'Employee on this call', 'موظف هذه المكالمة')} value={r.employeeId ?? ''} onChange={(e) => void change(r.id, { employeeId: e.target.value || null })} data-testid={`select-employee-${r.id}`}>
                        <option value="">{bi(lang, 'Not set', 'غير محدد')}</option>
                        {employees.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
                      </select>
                    </td>
                    <td><span className={`badge ${state.color}`}>{state.text}</span></td>
                  </tr>
                );
              })}
              {shown.length === 0 && <tr><td colSpan={5} className="empty">{t('noResults', lang)}</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

export function ReportList({ lang, recordings, notify }: { lang: Lang; recordings: Recording[]; notify: (s: string) => void }) {
  const queryClient = useQueryClient();
  const { data: users = [] } = useListUsers();
  const share = async (r: Recording) => {
    try {
      await updateRecording(r.id, { reportShared: !r.reportShared });
    } catch (err) {
      notify(serverText(errorText(err, bi(lang, 'The change was not saved.', 'لم يتم حفظ التغيير.')), lang));
    }
    await queryClient.invalidateQueries({ queryKey: getListRecordingsQueryKey() });
  };
  return (
    <>
      <PageHead title={t('reportsTitle', lang)} subtitle={bi(lang, 'Open or download final call reports, and choose which ones the employee may read', 'افتح تقارير المكالمات أو نزلها، وحدد ما يمكن للموظف قراءته')} />
      <Card>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr>{[t('fileName', lang), t('dateTime', lang), t('employee', lang), bi(lang, 'Shared with employee', 'مشارك مع الموظف'), 'PDF'].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>
              {recordings.filter((r) => r.stage === 'done').map((r) => (
                <tr key={r.id} data-testid={`row-report-${r.id}`}>
                  <td><Link className="id-link" href={`/calls/${r.id}?tab=report`} dir="auto">{r.fileName}</Link></td>
                  <td>{formatDate(r.createdAt, lang)}</td>
                  <td>{users.find((u) => u.id === r.employeeId)?.displayName ?? '–'}</td>
                  <td><label className="filter"><input type="checkbox" checked={r.reportShared} disabled={!r.employeeId} onChange={() => void share(r)} data-testid={`checkbox-share-${r.id}`} />{r.reportShared ? bi(lang, 'Yes', 'نعم') : bi(lang, 'No', 'لا')}</label></td>
                  <td>{(['ar', 'en'] as const).map((code) => <a key={code} className="btn" style={{ marginInlineEnd: 5 }} href={`/api/recordings/${r.id}/report.pdf?lang=${code}`}><Download />{code === 'ar' ? 'عربي' : 'English'}</a>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
