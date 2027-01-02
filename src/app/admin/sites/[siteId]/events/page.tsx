import RequireAdmin from "@/components/RequireAdmin";
import AdminEvents from "@/components/events/AdminEvents";

export default async function Page({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  return (
    <RequireAdmin>
      <AdminEvents siteId={siteId} />
    </RequireAdmin>
  );
}
