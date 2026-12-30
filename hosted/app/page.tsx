import Entry from "@/app/entry";
import { requireChatGPTUser } from "@/app/server/chatgpt-auth";
import { member } from "@/app/server/store";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { userId } = await requireChatGPTUser("/");
  const me = await member(userId);
  return <Entry initial={me?.handle ?? ""} />;
}
