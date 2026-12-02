import { NotificationInbox } from "../inbox";

export default async function NotificationPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return (
    <NotificationInbox key={organizationId} organizationId={organizationId} />
  );
}
