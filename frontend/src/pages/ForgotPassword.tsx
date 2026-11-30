import { type FormEvent, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

import { BrandLogo } from "@/components/public-v2/BrandLogo";
import { PublicV2Shell } from "@/components/public-v2/PublicV2Shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestUserPasswordReset } from "@/features/users";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!email.trim() || isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    try {
      await requestUserPasswordReset(email.trim());
      setSent(true);
    } catch (requestError: any) {
      setError(requestError?.response?.data?.message || "We could not process this request. Please try again shortly.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <PublicV2Shell>
      <div className="flex min-h-screen items-center justify-center bg-hero-bg px-4 py-10">
        <div className="w-full max-w-md">
          <div className="mb-8 text-center">
            <Link className="inline-flex justify-center" to="/"><BrandLogo className="justify-center" size="lg" /></Link>
            <h1 className="mt-6 text-2xl font-bold text-foreground">Forgot your password?</h1>
            <p className="mt-2 text-sm text-muted-foreground">Enter your CRM email address to request a reset link.</p>
          </div>
          <Card className="border-border/60 p-6 shadow-lg sm:p-8">
            {sent ? (
              <div role="status" className="space-y-4 text-center">
                <p className="text-sm text-foreground">If an account exists for that email, a password reset link has been sent. Check your inbox and spam folder. The link expires in one hour.</p>
                <Button variant="outline" asChild><Link to="/login">Back to sign in</Link></Button>
              </div>
            ) : (
              <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
                <div>
                  <Label htmlFor="reset-email" className="mb-1.5 block text-sm font-medium text-foreground">Email address</Label>
                  <Input id="reset-email" type="email" autoComplete="email" required maxLength={254} value={email}
                    onChange={(event) => setEmail(event.target.value)} placeholder="you@company.com" className="h-11" />
                </div>
                {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                <Button type="submit" className="w-full" disabled={isSubmitting || !email.trim()} size="lg" variant="accent">
                  {isSubmitting ? "Sending..." : <><span>Send reset link</span><ArrowRight className="h-4 w-4" /></>}
                </Button>
                <div className="text-center"><Link className="text-sm text-muted-foreground underline" to="/login">Back to sign in</Link></div>
              </form>
            )}
          </Card>
        </div>
      </div>
    </PublicV2Shell>
  );
}
