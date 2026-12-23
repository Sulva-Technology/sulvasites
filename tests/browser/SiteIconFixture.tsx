import { createRoot } from "react-dom/client";

import SiteIconSection from "@/components/admin/site/SiteIconSection";

createRoot(document.getElementById("root")!).render(<SiteIconSection siteId="s1" hasLogo />);
