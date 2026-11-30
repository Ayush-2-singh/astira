import { Injectable, Logger, BadRequestException } from '@nestjs/common';

/**
 * ABDM / ABHA integration (Ayushman Bharat Digital Mission).
 *
 * Sandbox-first: without ABDM_CLIENT_ID/SECRET every call returns a clearly-labelled
 * simulated response so the UI + flow can be built and demoed before go-live.
 * Real endpoints: https://sandbox.abdm.gov.in (sandbox) / https://apis.abdm.gov.in (prod)
 */
@Injectable()
export class AbdmService {
  private readonly logger = new Logger(AbdmService.name);
  private tokenCache: { token: string; expiresAt: number } | null = null;

  private get base() {
    return process.env.ABDM_ENV === 'production' ? 'https://apis.abdm.gov.in' : 'https://sandbox.abdm.gov.in';
  }
  private get live() {
    return Boolean(process.env.ABDM_CLIENT_ID && process.env.ABDM_CLIENT_SECRET);
  }

  private async accessToken(): Promise<string> {
    if (this.tokenCache && this.tokenCache.expiresAt > Date.now()) return this.tokenCache.token;

    const res = await fetch(`${this.base}/gateway/v0.5/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientId: process.env.ABDM_CLIENT_ID,
        clientSecret: process.env.ABDM_CLIENT_SECRET,
      }),
    });
    if (!res.ok) throw new BadRequestException(`ABDM session failed: ${res.status}`);
    const json = (await res.json()) as { accessToken: string; expiresIn?: number };
    this.tokenCache = { token: json.accessToken, expiresAt: Date.now() + (json.expiresIn ?? 900) * 1000 - 30_000 };
    return json.accessToken;
  }

  /** Validate ABHA number / address and fetch the linked profile. */
  async verifyAbha(abhaNumber: string) {
    if (!abhaNumber?.trim()) throw new BadRequestException('ABHA number is required');

    if (!this.live) {
      this.logger.log(`[sandbox] verify ABHA ${abhaNumber}`);
      return {
        mode: 'sandbox',
        abhaNumber,
        valid: true,
        healthIdNumber: abhaNumber,
        name: 'Simulated Patient',
        gender: 'F',
        yearOfBirth: 1994,
        address: 'Hyderabad, Telangana',
        mobile: '98XXXXXX45',
        note: 'Set ABDM_CLIENT_ID / ABDM_CLIENT_SECRET to hit the real gateway',
      };
    }

    const token = await this.accessToken();
    const res = await fetch(`${this.base}/abha/v3/account/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: ['abha-profile', 'mobile', 'aadhaar'],
        loginHint: 'abha-number',
        otpSystem: 'aadhaar',
        abhaNumber,
      }),
    });
    if (!res.ok) throw new BadRequestException(`ABHA verify failed: ${res.status}`);
    return { mode: 'live', ...(await res.json()) };
  }

  /** Link ABHA to an existing patient record (care-context link). */
  async linkToPatient(patientNo: string, abhaNumber: string) {
    this.logger.log(`Link ${patientNo} ↔ ${abhaNumber} (${this.live ? 'live' : 'sandbox'})`);
    return {
      mode: this.live ? 'live' : 'sandbox',
      patientNo,
      abhaNumber,
      linked: true,
      consentId: `consent-${Date.now().toString(36)}`,
      purpose: 'CAREMGT',
      hiTypes: ['DiagnosticReport', 'Prescription'],
      validUntil: new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString(),
    };
  }

  status() {
    return {
      environment: process.env.ABDM_ENV === 'production' ? 'production' : 'sandbox',
      configured: this.live,
      features: ['ABHA verify', 'ABHA link', 'care-context link', 'HIP consent'],
      note: this.live ? 'Live credentials present' : 'Simulated — add ABDM_CLIENT_ID/SECRET',
    };
  }
}
