function statusTone(status: string) {
  switch (status.trim().toUpperCase().replaceAll('_', ' ')) {
    case 'NORMAL':
      return 'normal';
    case 'GREAT':
      return 'great';
    case 'GOOD':
    case 'ON TARGET':
    case 'HEALTHY':
    case 'SHIPPED':
    case 'DELIVERED':
      return 'good';
    case 'BAD':
    case 'ACTION NEEDED':
    case 'UNHEALTHY':
    case 'CANCELED':
    case 'CANCELLED':
      return 'bad';
    case 'WARNING':
    case 'AT RISK':
    case 'FAIR':
    case 'PENDING':
    case 'UNSHIPPED':
    case 'PARTIALLY SHIPPED':
      return 'warning';
    default:
      return 'neutral';
  }
}

export default function AccountHealthStatus({ status, compact = false }: { status: string; compact?: boolean }) {
  return <span className="account-health-statuses">{status.split(' / ').map((value, index) =>
    <span key={`${value}-${index}`} title={value} className={`account-health-status account-health-status-${statusTone(value)}`}>{compact && /not returned/i.test(value) ? 'Unavailable' : value}</span>
  )}</span>;
}
