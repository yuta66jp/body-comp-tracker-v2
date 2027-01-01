import { AUTH_REQUIRED_MESSAGE } from "@/lib/auth/actionErrors";

export function dataErrorMessage(status: number): string {
  switch (status) {
    case 400:
      return "対象のデータや日付を確認してください。";
    case 401:
      return AUTH_REQUIRED_MESSAGE;
    case 409:
      return "単位に対応した画面を再読み込みしてください。";
    default:
      return "データを取得できませんでした。時間をおいて再試行してください。";
  }
}

export class DataRequestError extends Error {
  constructor(status: number) {
    super(dataErrorMessage(status));
  }
}

export function requestErrorMessage(error: unknown): string {
  return error instanceof DataRequestError ? error.message : dataErrorMessage(500);
}
