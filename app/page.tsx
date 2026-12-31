import { accountNamespace } from "@/app/server/account-namespace";
import { deletionState } from "@/app/server/account-deletion";
import DeletionRecovery from "@/app/settings/deletion-recovery";
import Entry from "@/app/entry";
import { requireAuthUser } from "@/app/server/auth";
import { member } from "@/app/server/store";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { userId } = await requireAuthUser();
  const deletion = await deletionState(userId);
  if (deletion)
    return (
      <DeletionRecovery
        complete={deletion.phase === "complete"}
        namespace={accountNamespace(userId)}
        handle={deletion.handle}
      />
    );
  const me = await member(userId);
  return (
    <Entry initial={me?.handle ?? ""} namespace={accountNamespace(userId)} />
  );
}
