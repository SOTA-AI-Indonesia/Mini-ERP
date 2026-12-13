export type UserRole = 'owner' | 'operator'
export type UserStatus = 'onboarding' | 'active' | 'suspended'
export type DriveBackupStatus = 'not_applicable' | 'connected' | 'reauth_required'
export type ChallengePurpose = 'register' | 'login' | 'tutup_buku'

export interface UserRow {
  id: string
  google_sub: string
  name: string
  whatsapp: string
  email: string
  role: UserRole
  status: UserStatus
  enc_google_refresh_token: string | null
  drive_backup_status: DriveBackupStatus
  created_at: string
  updated_at: string
}

export interface WebAuthnCredentialRow {
  credential_id: string
  user_id: string
  public_key: string
  algorithm: number
  counter: number
  transports: string | null
  device_name: string | null
  created_at: string
}

export interface WebAuthnChallengeRow {
  challenge: string
  user_id: string | null
  purpose: ChallengePurpose
  expires_at: number
}

export interface RefreshTokenRow {
  token_hash: string
  user_id: string
  device_id: string | null
  expires_at: number
  revoked_at: number | null
}

export interface AuthUser {
  userId: string
  role: UserRole
  email: string
  name: string
}

export interface AppVariables {
  authUser?: AuthUser
  onboardingUser?: UserRow
}

export interface AppEnv {
  Bindings: Env
  Variables: AppVariables
}
