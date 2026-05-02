import { useState } from "react";
import { Activity, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useAuth } from "@/contexts/auth";
import { useT } from "@/i18n/LanguageProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LanguageToggle } from "@/components/language-toggle";

export default function SetupPage() {
  const { setup } = useAuth();
  const { t, dir } = useT();

  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    displayName: "",
    email: "",
    username: "",
    password: "",
    confirmPassword: "",
  });
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleChange(field: string, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (error) setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (form.password !== form.confirmPassword) {
      setError(t("profile.passwordMismatch"));
      return;
    }
    if (form.password.length < 8) {
      setError(t("auth.setup.passwordTooShort"));
      return;
    }

    setLoading(true);
    const { ok, error: err } = await setup({
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      displayName: form.displayName.trim() || undefined,
      email: form.email.trim(),
      username: form.username.trim(),
      password: form.password,
    });
    setLoading(false);
    if (!ok) setError(err ?? t("auth.setup.failed"));
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4" dir={dir}>
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-center gap-2 mb-6">
          <Activity className="h-8 w-8 text-primary" />
          <span className="text-2xl font-bold tracking-tight">{t("brand.title")}</span>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              <CardTitle>{t("auth.setup.title")}</CardTitle>
            </div>
            <CardDescription>{t("auth.setup.subtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="s-firstName">{t("auth.firstName")} *</Label>
                  <Input
                    id="s-firstName"
                    value={form.firstName}
                    onChange={(e) => handleChange("firstName", e.target.value)}
                    required
                    autoComplete="given-name"
                    autoFocus
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="s-lastName">{t("auth.lastName")} *</Label>
                  <Input
                    id="s-lastName"
                    value={form.lastName}
                    onChange={(e) => handleChange("lastName", e.target.value)}
                    required
                    autoComplete="family-name"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="s-displayName">{t("auth.displayName")}</Label>
                <Input
                  id="s-displayName"
                  value={form.displayName}
                  onChange={(e) => handleChange("displayName", e.target.value)}
                  placeholder={t("auth.displayNamePlaceholder")}
                  autoComplete="nickname"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="s-email">{t("auth.email")} *</Label>
                <Input
                  id="s-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => handleChange("email", e.target.value)}
                  required
                  autoComplete="email"
                  dir="ltr"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="s-username">{t("auth.username")} *</Label>
                <Input
                  id="s-username"
                  value={form.username}
                  onChange={(e) => handleChange("username", e.target.value)}
                  required
                  autoComplete="username"
                  dir="ltr"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="s-password">{t("auth.password")} *</Label>
                <div className="relative">
                  <Input
                    id="s-password"
                    type={showPwd ? "text" : "password"}
                    value={form.password}
                    onChange={(e) => handleChange("password", e.target.value)}
                    required
                    autoComplete="new-password"
                    dir="ltr"
                    className="pe-10"
                    minLength={8}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((v) => !v)}
                    className="absolute inset-y-0 end-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                    tabIndex={-1}
                  >
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">{t("auth.setup.passwordHint")}</p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="s-confirmPassword">{t("auth.confirmPassword")} *</Label>
                <Input
                  id="s-confirmPassword"
                  type="password"
                  value={form.confirmPassword}
                  onChange={(e) => handleChange("confirmPassword", e.target.value)}
                  required
                  autoComplete="new-password"
                  dir="ltr"
                />
              </div>

              {error && (
                <p className="text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">
                  {error}
                </p>
              )}

              <Button type="submit" className="w-full gap-2" disabled={loading}>
                <ShieldCheck className="h-4 w-4" />
                {loading ? t("auth.setup.submitting") : t("auth.setup.submit")}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="flex justify-center">
          <LanguageToggle compact={false} />
        </div>
      </div>
    </div>
  );
}
