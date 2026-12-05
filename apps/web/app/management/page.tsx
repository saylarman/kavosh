import { Workspace } from "../workspace";

export default async function ManagementPage({
  searchParams,
}: {
  searchParams: Promise<{ organization?: string | string[] }>;
}) {
  const { organization } = await searchParams;
  return (
    <Workspace
      management
      initialOrganizationId={
        typeof organization === "string" ? organization : undefined
      }
    />
  );
}
