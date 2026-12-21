import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { login, setAuthSession } from "@/features/auth";
import { getAuthLocation } from "@/features/auth/lib/auth-location";
import { useWorkspaceBranding } from "@/features/settings/context/workspace-branding";
import {
  APP_FEATURE_IDS,
  getFeatureAccessFromTenant,
  isOnboardingRequired,
  normalizeEnabledFeatures,
  setAvailableFeatures,
  setEnabledFeatures,
  setOnboardingCompleted,
} from "@/lib/enabled-features";

export const loginPageCss = `
  .zodo-signin-page,
  .zodo-signin-page * {
    box-sizing: border-box;
  }

  .zodo-signin-page {
    /* The sign-in page has its own fixed light palette; keep native controls
       (checkbox, autofill, scrollbars) light too when the app is in dark mode. */
    color-scheme: light;
    /* The global page-title rule colours every main h1 with --pl-ink, which turns
       near-white in dark mode; pin it so "Drive More Sales." stays dark on the light hero. */
    --pl-ink: #0F172A;
    min-height: 100vh;
    width: 100%;
    overflow-x: hidden;
    background: #F5F7FB;
    color: #111827;
    display: flex;
    flex-direction: column;
    padding: 0 16px 12px;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }

  .zodo-signin-page a {
    text-decoration: none;
    color: inherit;
  }

  .zodo-signin-page button {
    cursor: pointer;
    font-family: inherit;
  }

  .zodo-util-bar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    padding: 10px 24px;
    height: 52px;
    background: transparent;
    width: 100%;
    max-width: 1360px;
    margin: 0 auto;
    flex-shrink: 0;
  }

  .zodo-util-logo {
    height: 30px;
    width: auto;
    display: block;
  }

  .zodo-util-logo-link {
    display: none;
  }

  .zodo-util-right {
    display: flex;
    align-items: center;
    gap: 20px;
  }

  .zodo-util-link {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 500;
    color: #374151;
    transition: color 0.2s;
    border: 0;
    background: transparent;
    padding: 0;
  }

  .zodo-util-link:hover:not(:disabled) {
    color: #1D4ED8;
  }

  .zodo-util-link:disabled {
    cursor: default;
  }

  .zodo-field-input[aria-invalid="true"] {
    border-color: #DC2626;
    background: #ffffff;
  }

  .zodo-field-error {
    margin: -8px 0 12px;
    font-size: 12px;
    color: #B91C1C;
  }

  .zodo-form-error {
    margin: 0 0 12px;
    padding: 9px 12px;
    border: 1px solid #FECACA;
    border-radius: 8px;
    background: #FEF2F2;
    color: #991B1B;
    font-size: 13px;
    line-height: 1.4;
  }

  .zodo-soon-tag {
    margin-left: 4px;
    font-size: 11px;
    font-weight: 600;
    color: #64748B;
  }

  .zodo-util-link svg {
    width: 15px;
    height: 15px;
    flex-shrink: 0;
  }

  .zodo-signin-main {
    flex: 1;
    display: grid;
    grid-template-columns: 52% 48%;
    width: 100%;
    max-width: 1360px;
    margin: 0 auto;
    height: auto;
    min-height: 0;
    border: 1px solid #E2E8F0;
    border-radius: 18px;
    overflow: hidden;
    background: #ffffff;
    box-shadow: 0 6px 28px rgba(15, 23, 42, 0.05);
  }

  .zodo-promo-panel {
    background-color: #E8F0FB;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border-right: 1px solid #E2E8F0;
  }

  .zodo-promo-panel::before {
    content: "";
    position: absolute;
    inset: 0;
    background-image: url("/landing/signin-graphics/zodo-Sales-growth-login.jpg");
    background-size: cover;
    background-position: center;
    background-repeat: no-repeat;
    z-index: 0;
  }

  .zodo-promo-panel::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(247, 250, 255, 0.96) 0%, rgba(247, 250, 255, 0.86) 24%, rgba(247, 250, 255, 0.42) 44%, rgba(247, 250, 255, 0) 60%);
    z-index: 0;
    pointer-events: none;
  }

  .zodo-promo-body,
  .zodo-illus-wrap,
  .zodo-stats-strip {
    position: relative;
    z-index: 1;
  }

  .zodo-promo-body {
    padding: 26px 48px 12px;
    background: transparent;
    flex-shrink: 0;
  }

  .zodo-promo-logo {
    height: 42px;
    width: auto;
    display: block;
    margin-bottom: 16px;
  }

  .zodo-crm-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 14px;
    background: #DBEAFE;
    border-radius: 20px;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0;
    color: #1D4ED8;
    margin-bottom: 14px;
  }

  .zodo-crm-badge svg {
    width: 15px;
    height: 15px;
  }

  .zodo-promo-title {
    font-size: 32px;
    font-weight: 800;
    line-height: 1.15;
    color: #0F172A;
    margin: 0 0 12px;
    letter-spacing: -0.02em;
  }

  .zodo-promo-title .blue {
    color: #2563EB;
  }

  .zodo-promo-sub {
    font-size: 15px;
    font-weight: 400;
    color: #1F2937;
    line-height: 1.55;
    max-width: 430px;
    margin: 0 0 18px;
  }

  .zodo-feat-row {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
    max-width: 440px;
    align-items: stretch;
  }

  .zodo-feat-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 8px;
    padding: 14px 6px 12px;
    background: rgba(255, 255, 255, 0.94);
    border: 1px solid rgba(226, 232, 240, 0.9);
    border-radius: 10px;
    box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);
  }

  .zodo-feat-icon-box {
    width: 30px;
    height: 30px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .zodo-feat-icon-box svg {
    width: 26px;
    height: 26px;
    color: currentColor;
  }

  .zodo-icon-blue { color: #2563EB; }
  .zodo-icon-green { color: #16A34A; }
  .zodo-icon-indigo { color: #7C3AED; }
  .zodo-icon-orange { color: #F97316; }

  .zodo-feat-label {
    font-size: 12px;
    font-weight: 700;
    color: #1E293B;
    line-height: 1.3;
  }

  .zodo-illus-wrap {
    position: relative;
    width: 100%;
    flex: 1;
    min-height: 180px;
  }

  .zodo-start-card {
    position: absolute;
    bottom: 18px;
    left: 36px;
    width: 320px;
    background: #ffffff;
    border-radius: 14px;
    padding: 18px;
    box-shadow: 0 12px 30px rgba(15, 23, 42, 0.16);
    z-index: 2;
  }

  .zodo-trust-head {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 14px;
  }

  .zodo-trust-badge {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    background: #2563EB;
    display: inline-grid;
    place-items: center;
    flex: 0 0 auto;
  }

  .zodo-trust-badge svg {
    width: 15px;
    height: 15px;
    color: #ffffff;
  }

  .zodo-trust-title {
    margin: 0;
    font-size: 14px;
    font-weight: 800;
    color: #0F172A;
    letter-spacing: -0.01em;
  }

  .zodo-start-list {
    display: grid;
    gap: 9px;
  }

  .zodo-start-item {
    display: flex;
    align-items: center;
    gap: 9px;
    color: #334155;
    font-size: 12px;
    font-weight: 600;
  }

  .zodo-start-check {
    width: 17px;
    height: 17px;
    border-radius: 999px;
    background: #22C55E;
    color: #ffffff;
    display: inline-grid;
    place-items: center;
    flex: 0 0 auto;
  }

  .zodo-stats-strip {
    background: #0B193C;
    display: flex;
    align-items: center;
    justify-content: space-around;
    padding: 12px 24px 12px 36px;
    gap: 8px;
    width: 100%;
    flex-shrink: 0;
    height: 112px;
  }

  .zodo-s-stat {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .zodo-s-icon-box {
    width: 46px;
    height: 46px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    overflow: hidden;
    background: transparent;
  }

  .zodo-s-icon-box svg {
    width: 30px;
    height: 30px;
  }

  .zodo-si-blue { background: #1D4ED8; }
  .zodo-si-blue svg { color: #93C5FD; }
  .zodo-si-teal svg { color: #22D3EE; }
  .zodo-si-yellow svg { color: #FACC15; }

  .zodo-s-stat-text {
    font-size: 14px;
    font-weight: 700;
    color: #ffffff;
    line-height: 1.3;
  }

  .zodo-s-divider {
    width: 1px;
    height: 30px;
    background: rgba(255,255,255,0.14);
  }

  .zodo-login-panel {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    padding: 24px 48px;
    background: #ffffff;
    height: 100%;
  }

  .zodo-login-card {
    width: 100%;
    max-width: 470px;
    margin: 0 auto;
  }

  .zodo-login-heading {
    font-size: 28px;
    font-weight: 800;
    color: #0F172A;
    margin: 0 0 6px;
    letter-spacing: -0.02em;
  }

  .zodo-login-sub {
    font-size: 14px;
    color: #64748B;
    margin: 0 0 26px;
  }

  .zodo-field-label {
    display: block;
    font-size: 13px;
    font-weight: 700;
    color: #1F2937;
    margin-bottom: 6px;
  }

  .zodo-field-wrap {
    position: relative;
    margin-bottom: 14px;
  }

  .zodo-field-icon {
    position: absolute;
    left: 14px;
    top: 50%;
    transform: translateY(-50%);
    color: #64748B;
    pointer-events: none;
  }

  .zodo-field-icon svg {
    width: 17px;
    height: 17px;
  }

  .zodo-field-input {
    width: 100%;
    height: 46px;
    border: 1px solid #E2E8F0;
    border-radius: 9px;
    padding: 0 42px 0 40px;
    font-size: 14px;
    font-family: Inter, sans-serif;
    color: #111827;
    background: #F1F5F9;
    outline: none;
    transition: border-color 0.2s, box-shadow 0.2s, background 0.2s;
  }

  .zodo-field-input::placeholder {
    color: #94A3B8;
  }

  .zodo-field-input:focus {
    background: #ffffff;
    border-color: #2563EB;
    box-shadow: 0 0 0 3px rgba(37,99,235,0.12);
  }

  .zodo-eye-toggle {
    position: absolute;
    right: 13px;
    top: 50%;
    transform: translateY(-50%);
    background: none;
    border: none;
    padding: 4px;
    color: #94A3B8;
    cursor: pointer;
    display: flex;
    align-items: center;
    transition: color 0.2s;
  }

  .zodo-eye-toggle:hover {
    color: #374151;
  }

  .zodo-eye-toggle svg {
    width: 17px;
    height: 17px;
  }

  .zodo-options-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
  }

  .zodo-remember-label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    color: #334155;
    cursor: pointer;
    user-select: none;
    min-height: 44px;
  }

  .zodo-remember-checkbox {
    width: 16px;
    height: 16px;
    min-width: 16px !important;
    min-height: 16px !important;
    border-radius: 4px;
    border: 1.5px solid #CBD5E1;
    appearance: none;
    -webkit-appearance: none;
    background: #fff;
    cursor: pointer;
    position: relative;
    flex-shrink: 0;
    transition: background 0.2s, border-color 0.2s;
  }

  .zodo-remember-checkbox:checked {
    background: #2563EB;
    border-color: #2563EB;
  }

  .zodo-remember-checkbox:checked::after {
    content: "";
    position: absolute;
    left: 4.5px;
    top: 1.5px;
    width: 4px;
    height: 8px;
    border: 2px solid #fff;
    border-top: none;
    border-left: none;
    transform: rotate(45deg);
  }

  .zodo-forgot-link {
    font-size: 13.5px;
    font-weight: 600;
    color: #2563EB;
    transition: color 0.2s;
  }

  .zodo-forgot-link:hover {
    color: #1D4ED8;
  }

  .zodo-btn-login {
    width: 100%;
    height: 46px;
    background: #2563EB;
    color: #fff;
    font-size: 15.5px;
    font-weight: 700;
    border: none;
    border-radius: 9px;
    letter-spacing: 0.01em;
    transition: background 0.2s, transform 0.15s, box-shadow 0.2s;
    box-shadow: 0 2px 10px rgba(37,99,235,0.3);
    margin-bottom: 14px;
  }

  .zodo-btn-login:hover:not(:disabled) {
    background: #1D4ED8;
    transform: translateY(-1px);
    box-shadow: 0 4px 14px rgba(37,99,235,0.4);
  }

  .zodo-btn-login:disabled {
    cursor: not-allowed;
    opacity: 0.65;
  }

  .zodo-auth-switch {
    margin: -4px 0 14px;
    text-align: center;
    color: #6B7280;
    font-size: 13.5px;
  }

  .zodo-auth-switch a {
    color: #2563EB;
    font-weight: 700;
  }

  .zodo-or-divider {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
  }

  .zodo-or-divider::before,
  .zodo-or-divider::after {
    content: "";
    flex: 1;
    height: 1px;
    background: #E5E7EB;
  }

  .zodo-or-text {
    font-size: 12.5px;
    color: #64748B;
    white-space: nowrap;
    font-weight: 500;
  }

  .zodo-social-col {
    display: flex;
    flex-direction: column;
    gap: 9px;
    margin-bottom: 14px;
  }

  .zodo-btn-social {
    width: 100%;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 9px;
    background: #fff;
    border: 1px solid #E2E8F0;
    border-radius: 9px;
    font-size: 14.5px;
    font-weight: 600;
    color: #1F2937;
    transition: background 0.2s, border-color 0.2s, transform 0.15s;
  }

  .zodo-btn-social:hover:not(:disabled) {
    background: #F8FAFC;
    border-color: #CBD5E1;
    transform: translateY(-1px);
  }

  .zodo-btn-social:disabled {
    cursor: not-allowed;
    opacity: 0.52;
    transform: none;
  }

  .zodo-social-note {
    margin: -4px 0 10px;
    color: #64748B;
    font-size: 11px;
    line-height: 1.45;
    text-align: center;
  }

  .zodo-google-icon,
  .zodo-ms-icon,
  .zodo-apple-icon {
    width: 17px;
    height: 17px;
    flex-shrink: 0;
  }

  .zodo-secure-card {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 12px 14px;
    background: #EFF6FF;
    border: 1px solid #BFDBFE;
    border-radius: 10px;
  }

  .zodo-secure-icon {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .zodo-secure-icon svg {
    width: 18px;
    height: 18px;
    color: #2563EB;
  }

  .zodo-secure-title {
    font-size: 13px;
    font-weight: 700;
    color: #1D4ED8;
    margin-bottom: 2px;
  }

  .zodo-secure-desc {
    font-size: 12.5px;
    color: #4B5563;
    line-height: 1.45;
  }

  .zodo-site-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 24px 0;
    height: 40px;
    background: transparent;
    width: 100%;
    max-width: 1360px;
    margin: 0 auto;
    flex-shrink: 0;
  }

  .zodo-footer-copy,
  .zodo-footer-link {
    font-size: 12px;
    color: #4e4e4e;
  }

  .zodo-footer-nav {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .zodo-footer-link {
    transition: color 0.2s;
  }

  .zodo-footer-link:hover {
    color: #1D4ED8;
  }

  .zodo-footer-dot {
    font-size: 11px;
    color: #4e4e4e;
  }

  @media (min-width: 861px) and (max-height: 860px) {
    .zodo-signin-page { padding: 0 8px 8px; }
    .zodo-signin-main { border-radius: 14px; }
    .zodo-promo-body { padding: 18px 32px 8px 36px; }
    .zodo-promo-logo { height: 34px; margin-bottom: 10px; }
    .zodo-crm-badge { font-size: 11px; padding: 4px 12px; margin-bottom: 10px; }
    .zodo-promo-title { font-size: 26px; margin-bottom: 8px; }
    .zodo-promo-sub { margin-bottom: 12px; font-size: 14px; }
    .zodo-feat-card { padding: 10px 5px 9px; gap: 6px; }
    .zodo-feat-icon-box svg { width: 22px; height: 22px; }
    .zodo-feat-label { font-size: 11px; }
    .zodo-start-card { width: 300px; padding: 14px; }
    .zodo-trust-head { margin-bottom: 10px; }
    .zodo-start-list { gap: 7px; }
    .zodo-stats-strip { height: 96px; padding: 10px 20px 10px 30px; }
    .zodo-s-icon-box { width: 40px; height: 40px; }
    .zodo-s-icon-box svg { width: 26px; height: 26px; }
    .zodo-s-stat-text { font-size: 13px; }
    .zodo-login-panel { padding: 10px 36px; }
    .zodo-login-card { max-width: 440px; }
    .zodo-login-heading { font-size: 22px; margin-bottom: 3px; }
    .zodo-login-sub { font-size: 13px; margin-bottom: 14px; }
    .zodo-field-label { font-size: 12.5px; margin-bottom: 4px; }
    .zodo-field-wrap { margin-bottom: 9px; }
    .zodo-field-input { height: 40px; font-size: 13.5px; border-radius: 8px; }
    .zodo-field-icon { left: 12px; }
    .zodo-field-icon svg { width: 15px; height: 15px; }
    .zodo-eye-toggle { right: 11px; }
    .zodo-eye-toggle svg { width: 15px; height: 15px; }
    .zodo-options-row { margin-bottom: 12px; }
    .zodo-remember-label { min-height: 30px; font-size: 12.5px; gap: 6px; margin-bottom: 0; }
    .zodo-forgot-link { font-size: 12.5px; }
    .zodo-btn-login { height: 40px; font-size: 14.5px; margin-bottom: 10px; }
    .zodo-auth-switch { font-size: 12.5px; margin: 0 0 10px; }
    .zodo-or-divider { margin-bottom: 9px; }
    .zodo-social-col { gap: 7px; margin-bottom: 10px; }
    .zodo-btn-social { height: 36px; font-size: 13.5px; gap: 8px; }
    .zodo-google-icon,
    .zodo-ms-icon,
    .zodo-apple-icon { width: 15px; height: 15px; }
    .zodo-secure-card { padding: 8px 11px; gap: 8px; border-radius: 8px; }
    .zodo-secure-title { font-size: 12px; margin-bottom: 1px; }
    .zodo-secure-desc { font-size: 11.5px; line-height: 1.4; }
  }

  @media (min-width: 861px) and (max-height: 700px) {
    .zodo-promo-logo { height: 28px; margin-bottom: 8px; }
    .zodo-promo-title { font-size: 23px; }
    .zodo-promo-sub { font-size: 13px; }
    .zodo-stats-strip { height: 84px; }
    .zodo-login-heading { font-size: 20px; }
    .zodo-login-sub { margin-bottom: 10px; }
    .zodo-field-input { height: 38px; }
    .zodo-btn-login { height: 38px; }
    .zodo-btn-social { height: 33px; font-size: 13px; }
    .zodo-secure-desc { font-size: 11px; }
  }

  @media (max-width: 860px) {
    .zodo-signin-page {
      height: auto;
      min-height: 100vh;
      overflow-x: hidden;
      overflow-y: auto;
      padding: 0 12px 16px;
    }

    .zodo-util-bar {
      padding: 10px 8px;
      height: auto;
      min-height: 48px;
      justify-content: space-between;
    }

    .zodo-util-logo-link {
      display: block;
    }

    .zodo-signin-main {
      display: flex;
      flex-direction: column;
      flex: none;
      height: auto;
      min-height: auto;
      border-radius: 16px;
      margin: 0 auto;
      overflow: visible;
    }

    .zodo-promo-panel {
      display: none;
    }

    .zodo-login-panel {
      padding: 28px 20px;
      height: auto;
      justify-content: center;
      overflow-y: visible;
    }

    .zodo-login-card {
      max-width: 440px;
      width: 100%;
      margin: 0 auto;
    }

    .zodo-login-heading {
      font-size: 24px;
    }

    .zodo-login-sub {
      font-size: 14px;
      margin-bottom: 22px;
    }

    .zodo-field-input {
      height: 46px;
      font-size: 14px;
    }

    .zodo-btn-login {
      height: 46px;
      font-size: 15px;
    }

    .zodo-btn-social {
      height: 44px;
      font-size: 14px;
    }

    .zodo-site-footer {
      flex-direction: column;
      gap: 8px;
      padding: 14px 16px 20px;
      height: auto;
      text-align: center;
    }
  }

  @media (max-width: 480px) {
    .zodo-signin-page { padding: 0 8px 12px; }
    .zodo-util-bar { padding: 8px 4px; }
    .zodo-util-logo { height: 26px; }
    .zodo-util-right { gap: 12px; }
    .zodo-util-link { font-size: 12px; }
    .zodo-signin-main { border-radius: 12px; }
    .zodo-login-panel { padding: 20px 14px; }
    .zodo-login-heading { font-size: 22px; }
    .zodo-login-sub { margin-bottom: 16px; }
    .zodo-field-label { font-size: 12.5px; }
    .zodo-field-input { height: 44px; font-size: 13.5px; }
    .zodo-options-row { margin-bottom: 14px; }
    .zodo-remember-label,
    .zodo-forgot-link { font-size: 12.5px; }
    .zodo-btn-login { height: 44px; font-size: 14.5px; }
    .zodo-btn-social { height: 42px; font-size: 13.5px; }
    .zodo-secure-card { padding: 10px 12px; }
    .zodo-secure-title { font-size: 12.5px; }
    .zodo-secure-desc { font-size: 12px; }
    .zodo-site-footer { padding: 12px 8px 16px; }
    .zodo-footer-copy,
    .zodo-footer-link { font-size: 11px; }
    .zodo-footer-nav { gap: 8px 16px; flex-wrap: wrap; justify-content: center; }
    .zodo-footer-nav .zodo-footer-dot { display: none; }
    .zodo-remember-label { flex-shrink: 0; }
    .zodo-forgot-link { min-height: 44px; display: inline-flex; align-items: center; }
  }
`;

const STATIC_LOGIN_LOGO = "/landing/zodofavicon512by512.svg";
const REMEMBER_ME_PREFERENCE_KEY = "zodo:rememberMe";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readRememberMePreference(): boolean {
  try {
    return localStorage.getItem(REMEMBER_ME_PREFERENCE_KEY) === "true";
  } catch {
    return false;
  }
}

function saveRememberMePreference(value: boolean): void {
  try {
    localStorage.setItem(REMEMBER_ME_PREFERENCE_KEY, value ? "true" : "false");
  } catch {
    // Storage can be blocked (private mode); the choice still applies to this sign-in.
  }
}

type LoginFieldErrors = { email?: string; password?: string };

function validateLoginFields(email: string, password: string): LoginFieldErrors {
  const errors: LoginFieldErrors = {};
  const trimmed = email.trim();
  if (!trimmed) errors.email = "Enter your email address.";
  else if (!EMAIL_PATTERN.test(trimmed)) errors.email = "Enter a valid email address, like name@company.com.";
  if (!password) errors.password = "Enter your password.";
  return errors;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { branding } = useWorkspaceBranding();
  const [email, setEmail] = useState(() => (searchParams.get("email") || "").trim().toLowerCase());
  const [password, setPassword] = useState("");
  // Unticked unless the user chose "Remember me" last time on this device.
  const [rememberMe, setRememberMe] = useState(readRememberMePreference);
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const logoUrl = branding?.logoUrl || STATIC_LOGIN_LOGO;
  const logoAlt = branding?.companyName || "ZODO Sales";

  const handleSignIn = async () => {
    const errors = validateLoginFields(email, password);
    setFieldErrors(errors);
    setFormError(null);
    if (errors.email || errors.password) {
      document.getElementById(errors.email ? "signin-email" : "signin-password")?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await login({
        email: email.trim().toLowerCase(),
        password,
        location: await getAuthLocation(),
      });

      const data = response?.data as Record<string, any> | undefined;
      const accessToken = data?.tokens?.accessToken;

      if (!response?.success || !accessToken) {
        throw new Error(response?.message || "Invalid credentials.");
      }

      saveRememberMePreference(rememberMe);
      setAuthSession({
        persist: rememberMe,
        accessToken,
        refreshToken: data?.tokens?.refreshToken,
        user: data?.user,
        employee: data?.employee,
        tenant: data?.tenant,
        permissions: data?.permissions,
      });

      const availableFeatures = getFeatureAccessFromTenant(data?.tenant) ?? [...APP_FEATURE_IDS];
      const enabledFeatures = normalizeEnabledFeatures((data?.tenant as any)?.enabledFeatures);
      setAvailableFeatures(availableFeatures);
      setEnabledFeatures(enabledFeatures.length > 0 ? enabledFeatures : availableFeatures);
      setOnboardingCompleted((data?.tenant as any)?.onboardingCompleted === true);

      navigate(isOnboardingRequired() ? "/onboarding" : "/dashboard", { replace: true });
    } catch (error: any) {
      // Shown inline above the button (not as a toast, which covered the security note).
      setFormError(error?.response?.data?.message || error?.message || "Unable to sign in right now.");
    } finally {
      setIsSubmitting(false);
    }
  };


  return (
    <div className="zodo-signin-page">
      <style>{loginPageCss}</style>

      <header className="zodo-util-bar">
        <Link to="/" className="zodo-util-logo-link" aria-label={`${logoAlt} home`}>
          <img src={logoUrl} alt={logoAlt} className="zodo-util-logo" />
        </Link>
        <div className="zodo-util-right">
          <button
            type="button"
            className="zodo-util-link"
            disabled
            title="English is the only language available right now. More languages are coming soon."
            aria-label="Language: English. More languages are coming soon."
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <path d="M2 12h20" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
            EN
          </button>
          <Link to="/contact" className="zodo-util-link">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <path d="M9.09 9a3 3 0 1 1 5.82 1c0 2-3 2-3 4" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
            Need help?
          </Link>
        </div>
      </header>

      <main className="zodo-signin-main">
        <section className="zodo-promo-panel">
          <div className="zodo-promo-body">
            <Link to="/" aria-label={`${logoAlt} home`}>
              <img src={logoUrl} alt={logoAlt} className="zodo-promo-logo" />
            </Link>

            <div className="zodo-crm-badge">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
                <polyline points="16 7 22 7 22 13" />
              </svg>
              #1 CRM for Sales Teams
            </div>

            <h1 className="zodo-promo-title">
              Drive More Sales.
              <br />
              <span className="blue">Grow Your Business.</span>
            </h1>

            <p className="zodo-promo-sub">
              ZODO Sales helps you manage leads, track opportunities, and close deals faster — all in one place.
            </p>

            <div className="zodo-feat-row">
              <div className="zodo-feat-card">
                <div className="zodo-feat-icon-box zodo-icon-blue">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <span className="zodo-feat-label">
                  Manage
                  <br />
                  Leads
                </span>
              </div>
              <div className="zodo-feat-card">
                <div className="zodo-feat-icon-box zodo-icon-green">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="12" width="4" height="9" rx="1" />
                    <rect x="10" y="8" width="4" height="13" rx="1" />
                    <rect x="17" y="3" width="4" height="18" rx="1" />
                  </svg>
                </div>
                <span className="zodo-feat-label">
                  Track
                  <br />
                  Opportunities
                </span>
              </div>
              <div className="zodo-feat-card">
                <div className="zodo-feat-icon-box zodo-icon-indigo">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="m11 17 2 2a1 1 0 1 0 3-3" />
                    <path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4" />
                    <path d="m21 3 1 11h-2" />
                    <path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3" />
                    <path d="M3 4h8" />
                  </svg>
                </div>
                <span className="zodo-feat-label">
                  Boost
                  <br />
                  Conversions
                </span>
              </div>
              <div className="zodo-feat-card">
                <div className="zodo-feat-icon-box zodo-icon-orange">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                  </svg>
                </div>
                <span className="zodo-feat-label">
                  Grow
                  <br />
                  Revenue
                </span>
              </div>
            </div>
          </div>

          <div className="zodo-illus-wrap">
            <div className="zodo-start-card">
              <div className="zodo-trust-head">
                <span className="zodo-trust-badge">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </span>
                <p className="zodo-trust-title">Trusted by Growing Businesses</p>
              </div>
              <div className="zodo-start-list">
                <div className="zodo-start-item">
                  <span className="zodo-start-check">✓</span>
                  Real-time sales pipeline &amp; analytics
                </div>
                <div className="zodo-start-item">
                  <span className="zodo-start-check">✓</span>
                  Automate follow-ups &amp; reminders
                </div>
                <div className="zodo-start-item">
                  <span className="zodo-start-check">✓</span>
                  Collaborate with your team
                </div>
                <div className="zodo-start-item">
                  <span className="zodo-start-check">✓</span>
                  Close more deals, faster
                </div>
              </div>
            </div>
          </div>

          <div className="zodo-stats-strip">
            <div className="zodo-s-stat">
              <div className="zodo-s-icon-box zodo-si-blue">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <polyline points="9 12 11 14 15 10" />
                </svg>
              </div>
              <div className="zodo-s-stat-text">
                Secure
                <br />
                &amp; Reliable
              </div>
            </div>
            <div className="zodo-s-divider" />
            <div className="zodo-s-stat">
              <div className="zodo-s-icon-box zodo-si-teal">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M3 18v-6a9 9 0 0 1 18 0v6" />
                  <path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z" />
                </svg>
              </div>
              <div className="zodo-s-stat-text">
                Dedicated
                <br />
                Support
              </div>
            </div>
            <div className="zodo-s-divider" />
            <div className="zodo-s-stat">
              <div className="zodo-s-icon-box zodo-si-yellow">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                </svg>
              </div>
              <div className="zodo-s-stat-text">
                Built for
                <br />
                Growth
              </div>
            </div>
          </div>
        </section>

        <section className="zodo-login-panel">
          <div className="zodo-login-card">
            <h2 className="zodo-login-heading">Welcome back!</h2>
            <p className="zodo-login-sub">Log in to your ZODO Sales account</p>

            <form onSubmit={(event) => { event.preventDefault(); void handleSignIn(); }} noValidate>
              <label className="zodo-field-label" htmlFor="signin-email">Email address</label>
              <div className="zodo-field-wrap">
                <span className="zodo-field-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                    <polyline points="22,6 12,13 2,6" />
                  </svg>
                </span>
                <input
                  type="email"
                  id="signin-email"
                  name="email"
                  className="zodo-field-input"
                  placeholder="Enter your email address"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (fieldErrors.email) setFieldErrors((current) => ({ ...current, email: undefined }));
                  }}
                  aria-invalid={fieldErrors.email ? true : undefined}
                  aria-describedby={fieldErrors.email ? "signin-email-error" : undefined}
                  required
                />
              </div>
              {fieldErrors.email ? <p id="signin-email-error" className="zodo-field-error">{fieldErrors.email}</p> : null}

              <label className="zodo-field-label" htmlFor="signin-password">Password</label>
              <div className="zodo-field-wrap">
                <span className="zodo-field-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    <circle cx="12" cy="16" r="1.5" fill="currentColor" stroke="none" />
                    <path d="M12 16v2" stroke="currentColor" strokeLinecap="round" />
                  </svg>
                </span>
                <input
                  type={showPassword ? "text" : "password"}
                  id="signin-password"
                  name="password"
                  className="zodo-field-input"
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    if (fieldErrors.password) setFieldErrors((current) => ({ ...current, password: undefined }));
                  }}
                  aria-invalid={fieldErrors.password ? true : undefined}
                  aria-describedby={fieldErrors.password ? "signin-password-error" : undefined}
                  required
                />
                <button
                  type="button"
                  className="zodo-eye-toggle"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((current) => !current)}
                >
                  {showPassword ? (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                      <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>

              {fieldErrors.password ? <p id="signin-password-error" className="zodo-field-error">{fieldErrors.password}</p> : null}

              <div className="zodo-options-row">
                <label className="zodo-remember-label" htmlFor="rememberMe">
                  <input
                    type="checkbox"
                    id="rememberMe"
                    className="zodo-remember-checkbox"
                    name="remember"
                    checked={rememberMe}
                    onChange={(event) => setRememberMe(event.target.checked)}
                  />
                  <span title="Keep me signed in on this device after the browser is closed">Remember me</span>
                </label>
                <Link to="/forgot-password" className="zodo-forgot-link">Forgot password?</Link>
              </div>

              {formError ? <p className="zodo-form-error" role="alert">{formError}</p> : null}

              <button type="submit" className="zodo-btn-login" disabled={isSubmitting} aria-busy={isSubmitting || undefined}>
                {isSubmitting ? "Logging in..." : "Log in"}
              </button>
            </form>

            <p className="zodo-auth-switch">
              Don&apos;t have an account? <Link to="/signup">Sign up</Link>
            </p>

            <div className="zodo-or-divider">
              <span className="zodo-or-text">Single sign-on (coming soon)</span>
            </div>

            <div className="zodo-social-col">
              <button className="zodo-btn-social" type="button" disabled aria-disabled="true" title="Google sign-in is coming soon. Use your email and password for now.">
                <svg className="zodo-google-icon" viewBox="0 0 48 48">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                Continue with Google
                <span className="zodo-soon-tag">Soon</span>
              </button>

              <button className="zodo-btn-social" type="button" disabled aria-disabled="true" title="Microsoft sign-in is coming soon. Use your email and password for now.">
                <svg className="zodo-ms-icon" viewBox="0 0 23 23">
                  <rect x="1" y="1" width="10" height="10" fill="#F25022" />
                  <rect x="12" y="1" width="10" height="10" fill="#7FBA00" />
                  <rect x="1" y="12" width="10" height="10" fill="#00A4EF" />
                  <rect x="12" y="12" width="10" height="10" fill="#FFB900" />
                </svg>
                Continue with Microsoft
                <span className="zodo-soon-tag">Soon</span>
              </button>

              <button className="zodo-btn-social" type="button" disabled aria-disabled="true" title="Apple sign-in is coming soon. Use your email and password for now.">
                <svg className="zodo-apple-icon" viewBox="0 0 814 1000" fill="currentColor">
                  <path d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76 0-103.7 40.8-165.9 40.8s-105-43.9-150.3-108.8c-52.4-73.5-96.9-187.8-96.9-296.4 0-196.9 128.4-301.5 254.1-301.5 66.9 0 122.6 44.2 164.4 44.2 40 0 103.2-46.6 175.1-46.6 28.1 0 128.5 2.5 193.8 101.8zm-234.2-186.3c28.1-33.1 48.2-79.1 48.2-125.1 0-5.8-.6-12.2-1.9-17.3-46.2 1.9-101 30.8-133.8 67.3-25.7 28.8-49.2 74.8-49.2 121.4 0 6.4 1.3 12.8 1.9 14.7 2.5.3 6.5 1 10.4 1 40.6 0 87.4-27.2 124.4-62z" />
                </svg>
                Continue with Apple
                <span className="zodo-soon-tag">Soon</span>
              </button>
            </div>

            <p className="zodo-social-note">Social sign-in isn&apos;t available yet. Sign in with your email and password.</p>

            <div className="zodo-secure-card">
              <div className="zodo-secure-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <polyline points="9 12 11 14 15 10" />
                </svg>
              </div>
              <div>
                <div className="zodo-secure-title">Your data is secure</div>
                <div className="zodo-secure-desc">We use industry-standard encryption to keep your data safe and private.</div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="zodo-site-footer">
        <p className="zodo-footer-copy">© {new Date().getFullYear()} ZODO Sales. All rights reserved.</p>
        <nav className="zodo-footer-nav" aria-label="Legal links">
          <Link to="/privacy-policy" className="zodo-footer-link">Privacy Policy</Link>
          <span className="zodo-footer-dot">•</span>
          <Link to="/terms-of-service" className="zodo-footer-link">Terms of Service</Link>
          <span className="zodo-footer-dot">•</span>
          <Link to="/contact" className="zodo-footer-link">Support</Link>
        </nav>
      </footer>
    </div>
  );
}
