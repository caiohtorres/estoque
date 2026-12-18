export default function StatCard({ title, value, icon: Icon, tone = 'indigo', hint }) {
  return (
    <div className="stat-card">
      {Icon && <div className={`stat-icon ${tone}`}><Icon size={22} /></div>}
      <div className="stat-body">
        <span>{title}</span>
        <strong>{value}</strong>
        {hint && <small>{hint}</small>}
      </div>
    </div>
  )
}
