// How much the site is used: visits by day (the site's own counter,
// src/logic/visit.ts) and real use by week, without the demo's users.

import { useId } from 'react'
import { getUsage } from '../api/system'
import type { Usage as UsageData } from '../api/types'
import { useApi } from '../hooks/useApi'
import { ErrorState, PageLoading } from '../ui'
import admin from '../admin/admin.module.css'
import styles from './system.module.css'

// "2026-10-11" -> "11/10"
const short = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`

export function Usage() {
  const id = useId()
  const usage = useApi(getUsage, 'system-usage')
  return (
    <section className={admin.form} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={admin.formTitle}>
        שימוש באתר
      </h2>
      {!usage.data && usage.error ? (
        <ErrorState error={usage.error} onRetry={usage.reload} />
      ) : !usage.data ? (
        <PageLoading />
      ) : (
        <Numbers data={usage.data} />
      )}
    </section>
  )
}

function Numbers({ data }: { data: UsageData }) {
  const { days, weeks } = data
  const top = Math.max(1, ...days.map((d) => d.views))
  const lastWeek = days.slice(-7).reduce((sum, d) => sum + d.views, 0)
  const today = days[days.length - 1]
  const busiest = days.reduce((best, d) => (d.views > best.views ? d : best))
  return (
    <>
      <dl className={styles.totals}>
        <div>
          <dt>כניסות היום</dt>
          <dd>{today.views}</dd>
        </div>
        <div>
          <dt>מבקרים היום</dt>
          <dd>{today.visitors}</dd>
        </div>
        <div>
          <dt>כניסות ב-7 ימים</dt>
          <dd>{lastWeek}</dd>
        </div>
      </dl>

      <h3 className={styles.usageTitle}>כניסות ב-30 הימים האחרונים</h3>
      {/* The bars are a picture: what they show is said in the line under them, and each day in the table. */}
      <div className={styles.bars} aria-hidden="true">
        {days.map((d) => (
          <span key={d.day} title={`${short(d.day)}: ${d.views} כניסות, ${d.visitors} מבקרים`} style={{ blockSize: `${(d.views / top) * 100}%` }} />
        ))}
      </div>
      <p className={styles.note}>
        {busiest.views === 0
          ? 'עוד לא נספרו כניסות.'
          : `מ-${short(days[0].day)} עד ${short(today.day)}. היום העמוס ביותר: ${short(busiest.day)}, עם ${busiest.views} כניסות.`}
      </p>
      {busiest.views > 0 && (<details className={styles.usageDays}>
        <summary>הימים שבהם היו כניסות</summary>
        <Table
          name="כניסות לפי יום"
          head={['יום', 'כניסות', 'מבקרים']}
          rows={days.filter((d) => d.views > 0).reverse().map((d) => [short(d.day), d.views, d.visitors])}
        />
      </details>)}

      <h3 className={styles.usageTitle}>שימוש לפי שבוע, בלי משתמשי ההדגמה</h3>
      <Table
        name="שימוש לפי שבוע"
        head={['תחילת השבוע', 'הרשמות', 'הזמנות שמומשו', 'כניסות למקום']}
        rows={[...weeks].reverse().map((w) => [short(w.week), w.sign_ups, w.bookings, w.check_ins])}
      />
      <p className={styles.note}>
        מבקר הוא דפדפן, לא אדם: מי שנכנס גם מהטלפון וגם מהמחשב נספר פעמיים. הדפדפן הזה לא נספר, כי נכנסת בו כמנהל המערכת.
        חשבון שנמחק יורד גם מהספירה.
      </p>
    </>
  )
}

function Table({ name, head, rows }: { name: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <table className={styles.usageTable} aria-label={name}>
      <thead>
        <tr>
          {head.map((title) => (
            <th key={title} scope="col">{title}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([first, ...rest]) => (
          <tr key={first}>
            <th scope="row">{first}</th>
            {rest.map((value, i) => (
              <td key={head[i + 1]}>{value}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
