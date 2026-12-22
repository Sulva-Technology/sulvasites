import RequireAdmin from "@/components/RequireAdmin";
import AdminBookings from "@/components/booking/AdminBookings";

export default async function Page({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = await params;
  return (
    <RequireAdmin>
      <h1 className="sr-only">Bookings</h1>
      <AdminBookings siteId={siteId} />
    </RequireAdmin>
  );
}
