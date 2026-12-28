import type { AppSettingRow } from "../db/app-settings";
import { SMS_PACKAGE_NAME } from "../db/app-settings";

const recommendedPackages = new Set([
  "com.whatsapp",
  "com.whatsapp.w4b",
  "com.tencent.mm",
  "com.tencent.mobileqq",
  "com.tencent.tim",
  "com.tencent.wework",
  "org.telegram.messenger",
  "org.telegram.messenger.web",
  "org.thoughtcrime.securesms",
  "jp.naver.line.android",
  "com.facebook.orca",
  "com.facebook.mlite",
  "com.discord",
  "com.slack",
  "com.microsoft.teams",
  "com.kakao.talk",
  "com.google.android.apps.messaging",
  SMS_PACKAGE_NAME,
]);

export type AppSettingsSection = {
  title: string;
  data: AppSettingRow[];
};

/** Each filtered package has exactly one row, using the saved switch value. */
export function buildAppSettingsSections(
  settings: readonly AppSettingRow[],
  installed: ReadonlySet<string>,
  showSystem: boolean,
  search: string,
): AppSettingsSection[] {
  const query = search.trim().toLowerCase();
  const recommended: AppSettingRow[] = [];
  const others: AppSettingRow[] = [];
  const seen = new Set<string>();
  for (const row of [...settings].sort((a, b) =>
    a.appName.localeCompare(b.appName),
  )) {
    if (seen.has(row.packageName) || (!showSystem && row.isSystemApp)) continue;
    const packageName = row.packageName.toLowerCase();
    if (
      query &&
      !row.appName.toLowerCase().includes(query) &&
      !packageName.includes(query)
    )
      continue;
    seen.add(row.packageName);
    if (
      installed.has(row.packageName) &&
      row.canToggle &&
      recommendedPackages.has(packageName)
    ) {
      recommended.push(row);
    } else {
      others.push(row);
    }
  }

  return [
    { title: "Recommended", data: recommended },
    { title: "Other apps", data: others },
  ].filter((section) => section.data.length > 0);
}
