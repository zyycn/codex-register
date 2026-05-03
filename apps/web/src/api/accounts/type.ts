export interface AccountRecord {
  id: string;
  email: string;
  password: string;
  status: string;
  phoneNumber?: string | null;
  refreshToken?: string | null;
  updatedAt?: string;
  sub2apiStatus?: string;
  sub2apiMessage?: string;
  sub2apiUpdatedAt?: string | null;
}
