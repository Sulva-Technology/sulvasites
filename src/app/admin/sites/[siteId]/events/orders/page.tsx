import RequireAdmin from "@/components/RequireAdmin";
import EventOrders from "@/components/events/EventOrders";

export default async function Page({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  return (
    <RequireAdmin>
      <EventOrders siteId={siteId} basePath={`/admin/sites/${siteId}/events`} role="admin" section="events" />
    </RequireAdmin>
  );
}
