import { runStaffDirectoryMapperSmokeTest } from "./staffDirectoryMapperSmokeTest";
import { runProfileActionsSmokeTest } from "./profileActionsSmokeTest";
import { runProfileReviewExportSmokeTest } from "./profileReviewExportSmokeTest";
import { runSchedulingSettingsSmokeTest } from "./settingsSchemaSmokeTest";
import { runProfileStoreAdapterSmokeTest } from "./profileStoreAdapterSmokeTest";

export async function runSchedulingEngineSmokeTests(): Promise<void> {
  runStaffDirectoryMapperSmokeTest();
  await runProfileStoreAdapterSmokeTest();
  runProfileActionsSmokeTest();
  runProfileReviewExportSmokeTest();
  runSchedulingSettingsSmokeTest();
}
