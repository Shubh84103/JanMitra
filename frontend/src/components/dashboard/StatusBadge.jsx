const STATUS_CLASS_MAP = {
  Submitted: 'status-badge status-submitted',
  Pending: 'status-badge status-pending',
  'In Progress': 'status-badge status-in-progress',
  Resolved: 'status-badge status-resolved',
}

function StatusBadge({ status }) {
  const className = STATUS_CLASS_MAP[status] || 'status-badge'
  return <span className={className}>{status}</span>
}

export default StatusBadge
