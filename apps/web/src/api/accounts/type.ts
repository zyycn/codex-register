export interface AccountRecord {
  id: string;
  email: string;
  password: string;
  status: string;
  refreshToken?: string | null;
  updatedAt?: string;
  sub2apiStatus?: string;
  sub2apiMessage?: string;
}
