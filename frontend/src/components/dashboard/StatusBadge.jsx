import { useLanguage } from '../../i18n/LanguageContext.jsx'

const STATUS_CLASS_MAP = {
  Submitted: 'status-badge status-submitted',
  'Under Review': 'status-badge status-pending',
  Pending: 'status-badge status-pending',
  Assigned: 'status-badge status-in-progress',
  'In Progress': 'status-badge status-in-progress',
  Resolved: 'status-badge status-resolved',
  Rejected: 'status-badge status-rejected',
}

function StatusBadge({ status }) {
  const { tStatus } = useLanguage()
  const className = STATUS_CLASS_MAP[status] || 'status-badge'
  return <span className={className}>{tStatus(status)}</span>
}

export default StatusBadge
