import { redirect } from "next/navigation";

import { DiaryAsk } from "@/components/DiaryAsk/DiaryAsk";
import { todayLocalISO } from "@/lib/date";
import { listSavedDiaryAnswers } from "@/lib/diary-ask.server";
import { createClient } from "@/lib/supabase/server";
import styles from "./page.module.scss";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function AskPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const saved = await listSavedDiaryAnswers(user.id, todayLocalISO());

  return (
    <main className={styles.main}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Loggar</p>
        <h1 className={styles.title}>Fråga</h1>
        <p className={styles.lead}>
          Ställ en fråga. Svaret läses ur allt du har loggat: dagbok, mat, kropp,
          vanor, media, uppgifter, live och pengar. Spara det du vill ha kvar.
        </p>
        {saved.error ? <p className={styles.error}>{saved.error}</p> : null}
      </header>
      <DiaryAsk saved={saved.items} tableMissing={saved.tableMissing} />
    </main>
  );
}
