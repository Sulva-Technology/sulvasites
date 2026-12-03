import { isIP } from "node:net";

export function signupNetworkIp(request: Request, isVercel: boolean): string | null {
  if (!isVercel) return null;
  const ip = request.headers.get("x-vercel-forwarded-for")?.trim() ?? "";
  if (!isIP(ip) || ip.includes("%")) return null;
  return isIP(ip) === 6 ? new URL(`http://[${ip}]`).hostname.slice(1, -1) : ip;
}

export function signupBuildBudgets(userId: string, ip: string | null): { key: string; limit: number }[] {
  const budgets = [{ key: `signup-build-account:${userId}`, limit: 5 }];
  if (ip) budgets.push({ key: `signup-build-network:${ip}`, limit: 30 });
  return budgets;
}
