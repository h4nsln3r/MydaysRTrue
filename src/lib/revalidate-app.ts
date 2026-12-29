import { revalidatePath } from "next/cache";
import { invalidateReadCache } from "@/lib/read-cache.server";

/** Refresh the app after a save and drop the short read cache. */
export function revalidateApp(): void {
  invalidateReadCache();
  revalidatePath("/", "layout");
}
