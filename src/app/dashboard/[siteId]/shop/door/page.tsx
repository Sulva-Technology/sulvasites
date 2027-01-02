"use client";

import ShopFrame from "@/components/dashboard/ShopFrame";
import DoorCheckIn from "@/components/shop-admin/DoorCheckIn";

export default function Page() {
  return <ShopFrame render={(p) => <DoorCheckIn {...p} />} />;
}
