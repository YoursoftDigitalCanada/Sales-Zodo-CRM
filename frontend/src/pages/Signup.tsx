import { Fragment, useMemo, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { OtpInput } from "@/components/signup/OtpInput";
import { useWorkspaceBranding } from "@/features/settings/context/workspace-branding";
import {
  COMPANY_TYPES,
  COUNTRIES,
  PLAN_CARDS,
  STEPS,
  formatTimer,
  useSignupWizard,
} from "@/hooks/useSignupWizard";
import { loginPageCss } from "./Login";

const signupPageCss = `
  .zodo-su-steps {
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0 0 20px;
  }

  .zodo-su-step {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    min-width: 52px;
  }

  .zodo-su-dot {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    border: 2px solid #CBD5E1;
    background: #ffffff;
    color: #64748B;
    display: grid;
    place-items: center;
    font-size: 12.5px;
    font-weight: 700;
    transition: background 0.2s, border-color 0.2s, color 0.2s, box-shadow 0.2s;
  }

  .zodo-su-dot svg {
    width: 14px;
    height: 14px;
  }

  .zodo-su-step.done .zodo-su-dot {
    background: #2563EB;
    border-color: #2563EB;
    color: #ffffff;
  }

  .zodo-su-step.current .zodo-su-dot {
    border-color: #2563EB;
    color: #2563EB;
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.12);
  }

  .zodo-su-step-label {
    font-size: 10.5px;
    font-weight: 600;
    color: #94A3B8;
    white-space: nowrap;
  }

  .zodo-su-step.done .zodo-su-step-label,
  .zodo-su-step.current .zodo-su-step-label {
    color: #1F2937;
  }

  .zodo-su-line {
    flex: 1;
    min-width: 12px;
    height: 2px;
    background: #E2E8F0;
    margin: 0 4px 18px;
    border-radius: 2px;
    transition: background 0.2s;
  }

  .zodo-su-line.done {
    background: #2563EB;
  }

  .zodo-su-title {
    font-size: 22px;
    font-weight: 800;
    color: #0F172A;
    letter-spacing: -0.01em;
    margin: 0 0 4px;
  }

  .zodo-su-sub {
    font-size: 13.5px;
    color: #64748B;
    margin: 0 0 20px;
    line-height: 1.5;
  }

  .zodo-su-grid2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .zodo-field-error {
    margin-top: 5px;
    font-size: 12px;
    font-weight: 600;
    color: #DC2626;
  }

  .zodo-field-hint {
    margin-top: 5px;
    font-size: 11.5px;
    color: #64748B;
  }

  .zodo-su-opt {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    text-align: left;
    padding: 12px;
    border: 1.5px solid #E2E8F0;
    border-radius: 10px;
    background: #F8FAFC;
    transition: border-color 0.2s, background 0.2s, box-shadow 0.2s;
  }

  .zodo-su-opt:hover {
    border-color: #93C5FD;
  }

  .zodo-su-opt.selected {
    border-color: #2563EB;
    background: #EFF6FF;
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
  }

  .zodo-su-opt-icon {
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: #ffffff;
    border: 1px solid #E2E8F0;
    display: grid;
    place-items: center;
    color: #2563EB;
    flex-shrink: 0;
  }

  .zodo-su-opt-icon svg {
    width: 17px;
    height: 17px;
  }

  .zodo-su-opt-label {
    font-size: 13px;
    font-weight: 700;
    color: #1E293B;
  }

  .zodo-su-opt-desc {
    font-size: 11.5px;
    color: #64748B;
    line-height: 1.4;
  }

  .zodo-su-opt-check {
    position: absolute;
    top: 10px;
    right: 10px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #2563EB;
    color: #ffffff;
    display: grid;
    place-items: center;
  }

  .zodo-su-opt-check svg {
    width: 10px;
    height: 10px;
  }

  .zodo-su-plans {
    display: grid;
    gap: 12px;
  }

  .zodo-su-plan {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 12px;
    text-align: left;
    padding: 14px;
    border: 1.5px solid #E2E8F0;
    border-radius: 10px;
    background: #F8FAFC;
    transition: border-color 0.2s, background 0.2s, box-shadow 0.2s;
  }

  .zodo-su-plan:hover {
    border-color: #93C5FD;
  }

  .zodo-su-plan.selected {
    border-color: #2563EB;
    background: #EFF6FF;
    box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.1);
  }

  .zodo-su-plan-main {
    flex: 1;
    min-width: 0;
  }

  .zodo-su-plan-name {
    font-size: 14px;
    font-weight: 800;
    color: #0F172A;
  }

  .zodo-su-plan-desc {
    font-size: 11.5px;
    color: #64748B;
    line-height: 1.45;
    margin: 2px 0 8px;
  }

  .zodo-su-plan-feats {
    display: grid;
    gap: 5px;
  }

  .zodo-su-plan-feat {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    font-weight: 600;
    color: #334155;
  }

  .zodo-su-plan-feat svg {
    width: 13px;
    height: 13px;
    color: #16A34A;
    flex-shrink: 0;
  }

  .zodo-su-plan-price {
    text-align: right;
    flex-shrink: 0;
  }

  .zodo-su-plan-amount {
    font-size: 18px;
    font-weight: 800;
    color: #0F172A;
    line-height: 1.1;
  }

  .zodo-su-plan-per {
    font-size: 10.5px;
    color: #64748B;
    font-weight: 600;
  }

  .zodo-su-plan-badge {
    position: absolute;
    top: -9px;
    right: 12px;
    background: #2563EB;
    color: #ffffff;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.02em;
    padding: 2px 9px;
    border-radius: 999px;
  }

  .zodo-su-plan-note {
    font-size: 11.5px;
    color: #64748B;
    text-align: center;
    margin: 2px 0 0;
  }

  .zodo-btn-back {
    width: 100%;
    height: 46px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    background: #ffffff;
    border: 1px solid #E2E8F0;
    border-radius: 9px;
    color: #334155;
    font-size: 14.5px;
    font-weight: 600;
    transition: background 0.2s, border-color 0.2s;
  }

  .zodo-btn-back:hover {
    background: #F8FAFC;
    border-color: #CBD5E1;
  }

  .zodo-btn-back svg {
    width: 16px;
    height: 16px;
  }

  .zodo-btn-row {
    display: grid;
    grid-template-columns: 1fr 1.5fr;
    gap: 10px;
  }

  .zodo-btn-row .zodo-btn-login {
    margin-bottom: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }

  .zodo-btn-row .zodo-btn-login svg {
    width: 16px;
    height: 16px;
  }

  .zodo-su-phone-row {
    display: flex;
    gap: 8px;
  }

  .zodo-su-dial {
    min-width: 76px;
    height: 46px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px solid #E2E8F0;
    border-radius: 9px;
    background: #F1F5F9;
    font-size: 13.5px;
    font-weight: 700;
    color: #334155;
    flex-shrink: 0;
  }

  .zodo-su-otp-meta {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    margin: 0 0 14px;
  }

  .zodo-su-otp-sent {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 12px;
    border-radius: 999px;
    background: #DCFCE7;
    border: 1px solid #BBF7D0;
    color: #15803D;
    font-size: 12px;
    font-weight: 700;
  }

  .zodo-su-otp-sent svg {
    width: 13px;
    height: 13px;
  }

  .zodo-su-timer {
    font-size: 12px;
    color: #64748B;
  }

  .zodo-su-timer strong {
    color: #0F172A;
  }

  .zodo-su-resend {
    background: none;
    border: none;
    padding: 0;
    font-size: 12.5px;
    font-weight: 700;
    color: #2563EB;
    transition: color 0.2s;
  }

  .zodo-su-resend:hover {
    color: #1D4ED8;
  }

  .zodo-su-debug {
    margin-top: 8px;
    font-size: 12px;
    font-weight: 700;
    color: #1D4ED8;
    text-align: center;
  }

  .zodo-su-otp-wrap {
    margin: 0 0 16px;
  }

  @media (min-width: 861px) and (max-height: 860px) {
    .zodo-su-steps { margin-bottom: 14px; }
    .zodo-su-title { font-size: 20px; }
    .zodo-su-sub { font-size: 12.5px; margin-bottom: 14px; }
    .zodo-btn-back,
    .zodo-btn-row .zodo-btn-login { height: 40px; font-size: 14px; }
    .zodo-su-dial { height: 40px; }
  }

  @media (max-width: 480px) {
    .zodo-su-grid2 { grid-template-columns: 1fr; }
    .zodo-su-step-label { display: none; }
    .zodo-su-step { min-width: 34px; }
    .zodo-btn-row { grid-template-columns: 1fr; }
    .zodo-su-plan { flex-direction: column; }
    .zodo-su-plan-price { text-align: left; }
  }
`;

const STATIC_SIGNUP_LOGO = "/landing/zodofavicon512by512.svg";

function Svg({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

const ICON_USER = (
  <>
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </>
);

const ICON_MAIL = (
  <>
    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
    <polyline points="22,6 12,13 2,6" />
  </>
);

const ICON_LOCK = (
  <>
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </>
);

const ICON_EYE = (
  <>
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
    <circle cx="12" cy="12" r="3" />
  </>
);

const ICON_EYE_OFF = (
  <>
    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
    <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </>
);

const ICON_ROCKET = (
  <>
    <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" />
    <path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
    <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0" />
    <path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" />
  </>
);

const ICON_BUILDING = (
  <>
    <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" />
    <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
    <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
    <path d="M10 6h4" />
    <path d="M10 10h4" />
    <path d="M10 14h4" />
    <path d="M10 18h4" />
  </>
);

const ICON_LANDMARK = (
  <>
    <line x1="3" x2="21" y1="22" y2="22" />
    <line x1="6" x2="6" y1="18" y2="11" />
    <line x1="10" x2="10" y1="18" y2="11" />
    <line x1="14" x2="14" y1="18" y2="11" />
    <line x1="18" x2="18" y1="18" y2="11" />
    <polygon points="12 2 20 7 4 7" />
  </>
);

const ICON_GLOBE = (
  <>
    <circle cx="12" cy="12" r="10" />
    <path d="M2 12h20" />
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
  </>
);

const ICON_PHONE = (
  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
);

const ICON_CHECK = <polyline points="20 6 9 17 4 12" />;

const ICON_ARROW_LEFT = (
  <>
    <line x1="19" y1="12" x2="5" y2="12" />
    <polyline points="12 19 5 12 12 5" />
  </>
);

const ICON_ARROW_RIGHT = (
  <>
    <line x1="5" y1="12" x2="19" y2="12" />
    <polyline points="12 5 19 12 12 19" />
  </>
);

const ICON_SHIELD = (
  <>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <polyline points="9 12 11 14 15 10" />
  </>
);

const ICON_TREND = (
  <>
    <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
    <polyline points="16 7 22 7 22 13" />
  </>
);

const companyIcons: Record<string, ReactNode> = {
  individual: ICON_USER,
  startup: ICON_ROCKET,
  sme: ICON_BUILDING,
  enterprise: ICON_LANDMARK,
};

function maskEmail(value: string) {
  if (!value || !value.includes("@")) return value;
  const [local, domain] = value.split("@");
  return `${local.slice(0, 2)}${"*".repeat(Math.max(local.length - 2, 2))}@${domain}`;
}

function StepIndicator({ currentStep }: { currentStep: number }) {
  return (
    <div className="zodo-su-steps" aria-label={`Step ${currentStep} of ${STEPS.length}`}>
      {STEPS.map((step, index) => (
        <Fragment key={step.id}>
          <div className={`zodo-su-step ${step.id < currentStep ? "done" : step.id === currentStep ? "current" : ""}`}>
            <span className="zodo-su-dot">{step.id < currentStep ? <Svg>{ICON_CHECK}</Svg> : step.id}</span>
            <span className="zodo-su-step-label">{step.label}</span>
          </div>
          {index < STEPS.length - 1 ? <div className={`zodo-su-line ${step.id < currentStep ? "done" : ""}`} /> : null}
        </Fragment>
      ))}
    </div>
  );
}

const stepCopy: Record<number, { title: string; sub: string }> = {
  1: { title: "Create your account", sub: "Start your 14-day trial. No credit card required." },
  2: { title: "Company details", sub: "Tell us about your business so we can tailor your workspace." },
  3: { title: "Contact information", sub: "How can we reach you about your workspace?" },
  4: { title: "Choose your plan", sub: "Pick the plan that fits your team today. Upgrade anytime." },
  5: { title: "Verify your email", sub: "Enter the 6-digit code we sent to your work email." },
};

export default function SignupPage() {
  const wizard = useSignupWizard();
  const { branding } = useWorkspaceBranding();

  const logoUrl = branding?.logoUrl || STATIC_SIGNUP_LOGO;
  const logoAlt = branding?.companyName || "ZODO Sales";

  const currentCountry = useMemo(
    () => COUNTRIES.find((country) => country.code === wizard.form.countryCode) || COUNTRIES[0],
    [wizard.form.countryCode],
  );

  const copy = stepCopy[wizard.step] || stepCopy[1];

  const handleNext = () => {
    wizard.goNext();
  };

  const handleBack = () => {
    wizard.goBack();
  };

  return (
    <div className="zodo-signin-page">
      <style>{loginPageCss}</style>
      <style>{signupPageCss}</style>

      <header className="zodo-util-bar">
        <Link to="/" className="zodo-util-logo-link" aria-label={`${logoAlt} home`}>
          <img src={logoUrl} alt={logoAlt} className="zodo-util-logo" />
        </Link>
        <div className="zodo-util-right">
          <button type="button" className="zodo-util-link">
            <Svg>{ICON_GLOBE}</Svg>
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
              <Svg>{ICON_TREND}</Svg>
              14-Day Free Trial — No Card Required
            </div>

            <h1 className="zodo-promo-title">
              Start Selling Smarter.
              <br />
              <span className="blue">Close Deals Faster.</span>
            </h1>

            <p className="zodo-promo-sub">
              Set up your ZODO Sales workspace in minutes — leads, pipeline, proposals, and follow-ups in one place.
            </p>

            <div className="zodo-feat-row">
              <div className="zodo-feat-card">
                <div className="zodo-feat-icon-box zodo-icon-blue">
                  <Svg>{ICON_USER}</Svg>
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
                  <Svg>{ICON_CHECK}</Svg>
                </span>
                <p className="zodo-trust-title">Everything your team needs</p>
              </div>
              <div className="zodo-start-list">
                <div className="zodo-start-item">
                  <span className="zodo-start-check">✓</span>
                  Lead pipeline &amp; deal tracking
                </div>
                <div className="zodo-start-item">
                  <span className="zodo-start-check">✓</span>
                  Follow-up automation &amp; reminders
                </div>
                <div className="zodo-start-item">
                  <span className="zodo-start-check">✓</span>
                  Proposals, contracts &amp; invoices
                </div>
                <div className="zodo-start-item">
                  <span className="zodo-start-check">✓</span>
                  Reporting built for sales leaders
                </div>
              </div>
            </div>
          </div>

          <div className="zodo-stats-strip">
            <div className="zodo-s-stat">
              <div className="zodo-s-icon-box zodo-si-blue">
                <Svg>{ICON_SHIELD}</Svg>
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
            <StepIndicator currentStep={wizard.step} />

            <h2 className="zodo-su-title">{copy.title}</h2>
            <p className="zodo-su-sub">{copy.sub}</p>

            {wizard.step === 1 ? (
              <div>
                <label className="zodo-field-label" htmlFor="signup-name">Full name</label>
                <div className="zodo-field-wrap">
                  <span className="zodo-field-icon"><Svg>{ICON_USER}</Svg></span>
                  <input
                    id="signup-name"
                    className="zodo-field-input"
                    placeholder="Alex Morgan"
                    autoComplete="name"
                    value={wizard.form.name}
                    onBlur={() => wizard.markTouched(["name"])}
                    onChange={(event) => wizard.setField("name", event.target.value)}
                  />
                </div>
                {wizard.fieldError("name") ? <p className="zodo-field-error">{wizard.fieldError("name")}</p> : null}

                <label className="zodo-field-label" htmlFor="signup-email">Work email</label>
                <div className="zodo-field-wrap">
                  <span className="zodo-field-icon"><Svg>{ICON_MAIL}</Svg></span>
                  <input
                    id="signup-email"
                    type="email"
                    className="zodo-field-input"
                    placeholder="alex@company.com"
                    autoComplete="email"
                    value={wizard.form.email}
                    onBlur={() => wizard.markTouched(["email"])}
                    onChange={(event) => wizard.setField("email", event.target.value)}
                  />
                </div>
                {wizard.fieldError("email") ? <p className="zodo-field-error">{wizard.fieldError("email")}</p> : null}

                <label className="zodo-field-label" htmlFor="signup-password">Password</label>
                <div className="zodo-field-wrap">
                  <span className="zodo-field-icon"><Svg>{ICON_LOCK}</Svg></span>
                  <input
                    id="signup-password"
                    type={wizard.showPassword ? "text" : "password"}
                    className="zodo-field-input"
                    placeholder="Minimum 6 characters"
                    autoComplete="new-password"
                    value={wizard.form.password}
                    onBlur={() => wizard.markTouched(["password"])}
                    onChange={(event) => wizard.setField("password", event.target.value)}
                  />
                  <button
                    type="button"
                    className="zodo-eye-toggle"
                    aria-label={wizard.showPassword ? "Hide password" : "Show password"}
                    onClick={() => wizard.setShowPassword(!wizard.showPassword)}
                  >
                    <Svg>{wizard.showPassword ? ICON_EYE_OFF : ICON_EYE}</Svg>
                  </button>
                </div>
                {wizard.fieldError("password") ? <p className="zodo-field-error">{wizard.fieldError("password")}</p> : null}

                <label className="zodo-field-label" htmlFor="signup-confirm">Confirm password</label>
                <div className="zodo-field-wrap">
                  <span className="zodo-field-icon"><Svg>{ICON_LOCK}</Svg></span>
                  <input
                    id="signup-confirm"
                    type={wizard.showConfirmPassword ? "text" : "password"}
                    className="zodo-field-input"
                    placeholder="Re-enter password"
                    autoComplete="new-password"
                    value={wizard.form.confirmPassword}
                    onBlur={() => wizard.markTouched(["confirmPassword"])}
                    onChange={(event) => wizard.setField("confirmPassword", event.target.value)}
                  />
                  <button
                    type="button"
                    className="zodo-eye-toggle"
                    aria-label={wizard.showConfirmPassword ? "Hide password" : "Show password"}
                    onClick={() => wizard.setShowConfirmPassword(!wizard.showConfirmPassword)}
                  >
                    <Svg>{wizard.showConfirmPassword ? ICON_EYE_OFF : ICON_EYE}</Svg>
                  </button>
                </div>
                {wizard.fieldError("confirmPassword") ? <p className="zodo-field-error">{wizard.fieldError("confirmPassword")}</p> : null}

                <button type="button" className="zodo-btn-login" onClick={handleNext}>
                  Continue
                  <Svg>{ICON_ARROW_RIGHT}</Svg>
                </button>
              </div>
            ) : null}

            {wizard.step === 2 ? (
              <div>
                <label className="zodo-field-label" htmlFor="signup-company">Company name</label>
                <div className="zodo-field-wrap">
                  <span className="zodo-field-icon"><Svg>{ICON_BUILDING}</Svg></span>
                  <input
                    id="signup-company"
                    className="zodo-field-input"
                    placeholder="Acme Inc."
                    autoComplete="organization"
                    value={wizard.form.companyName}
                    onBlur={() => wizard.markTouched(["companyName"])}
                    onChange={(event) => wizard.setField("companyName", event.target.value)}
                  />
                </div>
                {wizard.fieldError("companyName") ? <p className="zodo-field-error">{wizard.fieldError("companyName")}</p> : null}

                <span className="zodo-field-label">Company type</span>
                <div className="zodo-su-grid2" style={{ marginBottom: 16 }}>
                  {COMPANY_TYPES.map((companyType) => {
                    const isSelected = wizard.form.companyType === companyType.value;
                    return (
                      <button
                        key={companyType.value}
                        type="button"
                        className={`zodo-su-opt ${isSelected ? "selected" : ""}`}
                        onClick={() => wizard.setField("companyType", companyType.value)}
                      >
                        <span className="zodo-su-opt-icon"><Svg>{companyIcons[companyType.value] || ICON_BUILDING}</Svg></span>
                        <span className="zodo-su-opt-label">{companyType.label}</span>
                        <span className="zodo-su-opt-desc">{companyType.desc}</span>
                        {isSelected ? <span className="zodo-su-opt-check"><Svg>{ICON_CHECK}</Svg></span> : null}
                      </button>
                    );
                  })}
                </div>
                {wizard.fieldError("companyType") ? <p className="zodo-field-error">{wizard.fieldError("companyType")}</p> : null}

                <div className="zodo-btn-row">
                  <button type="button" className="zodo-btn-back" onClick={handleBack}>
                    <Svg>{ICON_ARROW_LEFT}</Svg>
                    Back
                  </button>
                  <button type="button" className="zodo-btn-login" onClick={handleNext}>
                    Continue
                    <Svg>{ICON_ARROW_RIGHT}</Svg>
                  </button>
                </div>
              </div>
            ) : null}

            {wizard.step === 3 ? (
              <div>
                <label className="zodo-field-label" htmlFor="signup-country">Country</label>
                <div className="zodo-field-wrap">
                  <span className="zodo-field-icon"><Svg>{ICON_GLOBE}</Svg></span>
                  <select
                    id="signup-country"
                    className="zodo-field-input"
                    value={wizard.form.countryCode}
                    onBlur={() => wizard.markTouched(["countryCode"])}
                    onChange={(event) => wizard.setField("countryCode", event.target.value as typeof wizard.form.countryCode)}
                  >
                    {COUNTRIES.map((country) => (
                      <option key={country.code} value={country.code}>
                        {country.name} ({country.dialCode})
                      </option>
                    ))}
                  </select>
                </div>
                {wizard.fieldError("countryCode") ? <p className="zodo-field-error">{wizard.fieldError("countryCode")}</p> : null}

                <label className="zodo-field-label" htmlFor="signup-phone">Phone number</label>
                <div className="zodo-field-wrap">
                  <div className="zodo-su-phone-row">
                    <span className="zodo-su-dial">{currentCountry.dialCode}</span>
                    <div className="zodo-field-wrap" style={{ flex: 1, marginBottom: 0 }}>
                      <span className="zodo-field-icon"><Svg>{ICON_PHONE}</Svg></span>
                      <input
                        id="signup-phone"
                        type="tel"
                        className="zodo-field-input"
                        placeholder="555 010 2200"
                        autoComplete="tel-national"
                        value={wizard.form.phone}
                        onBlur={() => wizard.markTouched(["phone"])}
                        onChange={(event) => wizard.setField("phone", event.target.value)}
                      />
                    </div>
                  </div>
                </div>
                {wizard.fieldError("phone") ? <p className="zodo-field-error">{wizard.fieldError("phone")}</p> : null}
                <p className="zodo-field-hint">Auto-detected from your locale. You can change this anytime.</p>

                <div className="zodo-btn-row" style={{ marginTop: 16 }}>
                  <button type="button" className="zodo-btn-back" onClick={handleBack}>
                    <Svg>{ICON_ARROW_LEFT}</Svg>
                    Back
                  </button>
                  <button type="button" className="zodo-btn-login" onClick={handleNext}>
                    Continue
                    <Svg>{ICON_ARROW_RIGHT}</Svg>
                  </button>
                </div>
              </div>
            ) : null}

            {wizard.step === 4 ? (
              <div>
                <div className="zodo-su-plans" style={{ marginBottom: 14 }}>
                  {PLAN_CARDS.map((plan) => {
                    const isSelected = wizard.form.plan === plan.key;
                    return (
                      <button
                        key={plan.key}
                        type="button"
                        className={`zodo-su-plan ${isSelected ? "selected" : ""}`}
                        onClick={() => wizard.setField("plan", plan.key)}
                      >
                        {plan.badge ? <span className="zodo-su-plan-badge">{plan.badge}</span> : null}
                        <span className="zodo-su-plan-main">
                          <span className="zodo-su-plan-name">{plan.name}</span>
                          <span className="zodo-su-plan-desc" style={{ display: "block" }}>{plan.description}</span>
                          <span className="zodo-su-plan-feats">
                            {plan.features.map((feature) => (
                              <span key={feature} className="zodo-su-plan-feat">
                                <Svg>{ICON_CHECK}</Svg>
                                {feature}
                              </span>
                            ))}
                          </span>
                        </span>
                        <span className="zodo-su-plan-price">
                          <span className="zodo-su-plan-amount" style={{ display: "block" }}>{plan.price}</span>
                          <span className="zodo-su-plan-per">/month</span>
                        </span>
                        {isSelected ? <span className="zodo-su-opt-check"><Svg>{ICON_CHECK}</Svg></span> : null}
                      </button>
                    );
                  })}
                </div>
                <p className="zodo-su-plan-note">Upgrade anytime without losing data or tenant settings.</p>

                <div className="zodo-btn-row" style={{ marginTop: 14 }}>
                  <button type="button" className="zodo-btn-back" onClick={handleBack}>
                    <Svg>{ICON_ARROW_LEFT}</Svg>
                    Back
                  </button>
                  <button type="button" className="zodo-btn-login" onClick={handleNext}>
                    Continue
                    <Svg>{ICON_ARROW_RIGHT}</Svg>
                  </button>
                </div>
              </div>
            ) : null}

            {wizard.step === 5 ? (
              <div>
                <div className="zodo-su-otp-meta">
                  <span className="zodo-su-otp-sent">
                    <Svg>{ICON_CHECK}</Svg>
                    {wizard.isSendingOtp ? "Sending code..." : `Code sent to ${maskEmail(wizard.otpSentTo || wizard.form.email)}`}
                  </span>
                  <span className="zodo-su-timer">
                    Expires in <strong>{formatTimer(wizard.otpExpiresIn || 0)}</strong>
                  </span>
                  <button type="button" className="zodo-su-resend" onClick={() => void wizard.requestOtp()}>
                    Resend code
                  </button>
                </div>

                <div className="zodo-su-otp-wrap">
                  <OtpInput disabled={wizard.isSubmitting} onChange={wizard.setOtpCode} value={wizard.otpCode} variant="zodo" />
                </div>
                {wizard.otpDebugCode ? <p className="zodo-su-debug">Debug OTP: {wizard.otpDebugCode}</p> : null}

                <div className="zodo-btn-row">
                  <button type="button" className="zodo-btn-back" disabled={wizard.isSubmitting} onClick={handleBack}>
                    <Svg>{ICON_ARROW_LEFT}</Svg>
                    Back
                  </button>
                  <button
                    type="button"
                    className="zodo-btn-login"
                    disabled={!wizard.stepValid[5] || wizard.isSubmitting}
                    onClick={() => void wizard.handleVerifyAndSignup()}
                  >
                    {wizard.isSubmitting ? "Creating workspace..." : "Verify & create account"}
                  </button>
                </div>
              </div>
            ) : null}

            <p className="zodo-auth-switch" style={{ marginTop: 14 }}>
              Already have an account? <Link to="/signin">Log in</Link>
            </p>

            <div className="zodo-secure-card">
              <div className="zodo-secure-icon">
                <Svg>{ICON_SHIELD}</Svg>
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
