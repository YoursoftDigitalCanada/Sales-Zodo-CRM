import { useState, type FormEvent } from "react";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { BrandLogo } from "@/components/public-v2/BrandLogo";
import { PublicV2Shell } from "@/components/public-v2/PublicV2Shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";
import { getPasswordError, PASSWORD_HINT } from "@/features/auth/lib/password-policy";
import { resetUserPassword } from "@/features/users";

export default function ResetPasswordPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const token = searchParams.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [touched, setTouched] = useState({ password: false, confirmPassword: false });

  // Same rule as signup and the server (features/auth/lib/password-policy).
  const passwordError = getPasswordError(password);
  const confirmError = !confirmPassword
    ? "Re-enter your new password."
    : confirmPassword !== password
      ? "Passwords do not match."
      : null;
  const showPasswordError = touched.password && passwordError;
  const showConfirmError = touched.confirmPassword && confirmError;

  const handleSubmit = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (!token) {
      toast({ title: "Invalid link", description: "This password setup link is missing its secure token.", variant: "destructive" });
      return;
    }
    setTouched({ password: true, confirmPassword: true });
    if (passwordError || confirmError) {
      document.getElementById(passwordError ? "reset-password" : "reset-confirm-password")?.focus();
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await resetUserPassword(token, password);
      toast({ title: "Password saved", description: "Your account is ready. Sign in to start using the CRM." });
      const loginPath = result.email ? `/login?email=${encodeURIComponent(result.email)}` : "/login";
      navigate(loginPath, { replace: true });
    } catch (error: any) {
      toast({
        title: "Password setup failed",
        description: error?.response?.data?.message || error?.message || "This link may be invalid or expired.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!token) {
    return (
      <PublicV2Shell>
        <div className="flex min-h-screen items-center justify-center bg-hero-bg px-4 py-10">
          <Card className="w-full max-w-md border-border/60 p-6 text-center shadow-lg sm:p-8">
            <h1 className="text-2xl font-bold text-foreground">Reset link required</h1>
            <p className="mt-3 text-sm text-muted-foreground">Request a password reset email to get a secure link.</p>
            <Button className="mt-6 w-full" asChild><Link to="/forgot-password">Request reset link</Link></Button>
          </Card>
        </div>
      </PublicV2Shell>
    );
  }

  return (
    <PublicV2Shell>
      <div className="flex min-h-screen items-center justify-center bg-hero-bg px-4 py-10">
        <div className="w-full max-w-md">
          <div className="mb-8 text-center">
            <Link className="inline-flex justify-center" to="/">
              <BrandLogo className="justify-center" size="lg" />
            </Link>
            <h1 className="mt-6 text-2xl font-bold text-foreground">Set your password</h1>
            <p className="mt-2 text-sm text-muted-foreground">Choose a secure password to activate your CRM access.</p>
          </div>

          <Card className="border-border/60 p-6 shadow-lg sm:p-8">
            <form className="space-y-5" noValidate onSubmit={(event) => void handleSubmit(event)}>
              {/* Hidden username lets password managers save the new password against the right account. */}
              {searchParams.get("email") ? (
                <input type="text" name="username" autoComplete="username" value={searchParams.get("email") || ""} readOnly hidden />
              ) : null}
              <div>
                <Label className="mb-1.5 block text-sm font-medium text-foreground" htmlFor="reset-password">New password</Label>
                <div className="relative">
                  <Input
                    id="reset-password"
                    name="new-password"
                    autoComplete="new-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    onBlur={() => setTouched((current) => ({ ...current, password: true }))}
                    aria-invalid={showPasswordError ? true : undefined}
                    aria-describedby="reset-password-hint"
                    className="h-11 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((current) => !current)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p id="reset-password-hint" className={showPasswordError ? "mt-2 text-xs text-destructive" : "mt-2 text-xs text-muted-foreground"}>
                  {showPasswordError ? passwordError : PASSWORD_HINT}
                </p>
              </div>

              <div>
                <Label className="mb-1.5 block text-sm font-medium text-foreground" htmlFor="reset-confirm-password">Confirm password</Label>
                <Input
                  id="reset-confirm-password"
                  name="confirm-password"
                  autoComplete="new-password"
                  type={showPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  onBlur={() => setTouched((current) => ({ ...current, confirmPassword: true }))}
                  aria-invalid={showConfirmError ? true : undefined}
                  aria-describedby={showConfirmError ? "reset-confirm-password-error" : undefined}
                  className="h-11"
                />
                {showConfirmError ? (
                  <p id="reset-confirm-password-error" className="mt-2 text-xs text-destructive">{confirmError}</p>
                ) : null}
              </div>

              <Button className="w-full" type="submit" disabled={isSubmitting} aria-busy={isSubmitting || undefined} size="lg" variant="accent">
                {isSubmitting ? "Saving..." : <><span>Save password</span><ArrowRight className="h-4 w-4" /></>}
              </Button>
            </form>
          </Card>
        </div>
      </div>
    </PublicV2Shell>
  );
}
