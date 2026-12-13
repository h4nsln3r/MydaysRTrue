import styles from "./week.module.scss";

export default function WeekLoading() {
  return (
    <main className={styles.main}>
      <p className={styles.kicker} role="status">
        Laddar veckan
      </p>
    </main>
  );
}
