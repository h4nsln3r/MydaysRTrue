"use client";

import { useTransition } from "react";
import { Button } from "@/components/Button/Button";
import { clearAppPageCache } from "@/components/AppResume/AppResume";
import { signOutAction } from "../actions";

export function SignOutButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      onClick={() =>
        startTransition(async () => {
          await clearAppPageCache();
          await signOutAction();
        })
      }
      loading={pending}
    >
      Sign out
    </Button>
  );
}
