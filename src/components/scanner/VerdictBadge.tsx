import { useI18n } from '../../i18n/context';
import type { ProductVerdict } from '../../lib/scanner/analyze';

/** EAT/LIMIT/AVOID use the guide's colours; CHECK is neutral (never green), so missing data never looks reassuring. */
export function VerdictBadge({ verdict, large }: { verdict: ProductVerdict; large?: boolean }) {
  const { m } = useI18n();
  return <span className={`badge ${verdict === 'check' ? 'verify' : verdict}${large ? ' large' : ''}`}>{m.scanner.verdicts[verdict]}</span>;
}
