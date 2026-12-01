import styles from "./MissingFoodNote.module.scss";

/** "saknas på 1 måltid", with the names on hover. */
export function MissingFoodNote({
  count,
  labels,
}: {
  count: number;
  labels: string[];
}) {
  const noun = count === 1 ? "måltid" : "måltider";
  const text = `saknas på ${count} ${noun}`;
  if (labels.length === 0) return <span>{text}</span>;

  return (
    <span className={styles.note} tabIndex={0} title={labels.join("\n")}>
      {text}
      <span className={styles.tip} role="tooltip">
        {labels.map((label, index) => (
          <span key={`${label}-${index}`} className={styles.line}>
            {label}
          </span>
        ))}
      </span>
    </span>
  );
}
