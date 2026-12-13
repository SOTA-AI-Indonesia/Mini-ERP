export type Role = 'owner' | 'operator';
export type DriveBackupStatus = 'not_applicable' | 'connected' | 'reauth_required';

export interface RegisterPayload {
	name: string;
	whatsapp: string;
	gmail: string;
	role: Role;
}

export interface PublicUser {
	id: string;
	name: string;
	email: string;
	whatsapp: string;
	role: Role;
	drive_backup_status: DriveBackupStatus;
}

/* ---------- WebAuthn (format JSON) ---------- */

export interface CredentialDescriptorJSON {
	id: string; // base64url
	type: 'public-key';
	transports?: AuthenticatorTransport[];
}

export interface CreationOptionsJSON {
	rp: PublicKeyCredentialRpEntity;
	user: { id: string; name: string; displayName: string }; // id: base64url
	challenge: string; // base64url
	pubKeyCredParams: PublicKeyCredentialParameters[];
	timeout?: number;
	excludeCredentials?: CredentialDescriptorJSON[];
	authenticatorSelection?: AuthenticatorSelectionCriteria;
	attestation?: AttestationConveyancePreference;
}

export interface RequestOptionsJSON {
	challenge: string; // base64url
	timeout?: number;
	rpId?: string;
	allowCredentials?: CredentialDescriptorJSON[];
	userVerification?: UserVerificationRequirement;
}

export interface RegistrationCredentialJSON {
	id: string;
	rawId: string;
	type: 'public-key';
	authenticatorAttachment?: string;
	clientExtensionResults: AuthenticationExtensionsClientOutputs;
	response: {
		clientDataJSON: string;
		attestationObject: string;
		transports?: AuthenticatorTransport[];
	};
}

export interface AuthenticationCredentialJSON {
	id: string;
	rawId: string;
	type: 'public-key';
	authenticatorAttachment?: string;
	clientExtensionResults: AuthenticationExtensionsClientOutputs;
	response: {
		clientDataJSON: string;
		authenticatorData: string;
		signature: string;
		userHandle?: string;
	};
}
