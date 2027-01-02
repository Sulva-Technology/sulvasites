import RequireAdmin from "@/components/RequireAdmin";
import DoorCheckIn from "@/components/shop-admin/DoorCheckIn";

export default async function Page({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  return (
    <RequireAdmin>
      <DoorCheckIn siteId={siteId} basePath={`/admin/sites/${siteId}/events`} role="admin" section="events" />
    </RequireAdmin>
  );
}
