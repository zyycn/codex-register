import request from "@/lib/request";

import type {
  GrokAccountAvailability,
  GrokAccountPage,
  GrokAccountQuery,
  GrokImportResult,
} from "../shared/grok.types";

export type GrokApiAccessTestResult = {
  accountId: string;
  status: "unchecked" | "normal" | "no-permission" | "test-failed";
  message: string;
};

export async function listGrokAccounts(query: GrokAccountQuery = {}): Promise<GrokAccountPage> {
  return request<GrokAccountPage>({
    method: "get",
    url: "/providers/grok/accounts",
    params: {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      availability: query.availability === "all" ? undefined : query.availability,
    },
  });
}

export async function importGrokAccountsCli(file: File): Promise<GrokImportResult> {
  const form = new FormData();
  form.append("file", file, file.name || "accounts_cli.txt");
  return request<GrokImportResult>({
    method: "post",
    url: "/providers/grok/account-imports/accounts-cli",
    data: form,
  });
}

export async function updateGrokAccountAvailability(
  accountId: string,
  availability: Exclude<GrokAccountAvailability, "claimed">,
): Promise<void> {
  await request({
    method: "patch",
    url: `/providers/grok/accounts/${accountId}/availability`,
    data: { availability },
  });
}

export async function deleteGrokAccount(accountId: string): Promise<void> {
  await request({
    method: "delete",
    url: `/providers/grok/accounts/${accountId}`,
  });
}

export async function testGrokAccountAccess(accountId: string): Promise<GrokApiAccessTestResult> {
  return request<GrokApiAccessTestResult>({
    method: "post",
    url: `/providers/grok/accounts/${accountId}/test-access`,
  });
}

export async function testGrokAccountAccessBatch(accountIds: string[]): Promise<GrokApiAccessTestResult[]> {
  return request<GrokApiAccessTestResult[]>({
    method: "post",
    url: "/providers/grok/accounts/test-access",
    data: { accountIds },
  });
}
