import Entry from "@/app/entry";
import { requireAuthUser } from "@/app/server/auth";
import { member } from "@/app/server/store";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { userId } = await requireAuthUser();
  const me = await member(userId);
  return <Entry initial={me?.handle ?? ""} />;
}
