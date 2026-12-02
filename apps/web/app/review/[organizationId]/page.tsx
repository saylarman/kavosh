import { ReviewBoard } from "../review-board";

export default async function ReviewBoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ observation?: string | string[] }>;
}) {
  const { organizationId } = await params;
  const { observation } = await searchParams;
  return (
    <ReviewBoard
      key={organizationId}
      organizationId={organizationId}
      observationId={typeof observation === "string" ? observation : undefined}
    />
  );
}
