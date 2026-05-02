import { useState } from "react";
import { Activity, Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/contexts/auth";
import { useT } from "@/i18n/LanguageProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LanguageToggle } from "@/components/language-toggle";

export default function LoginPage() {
  const { login } = useAuth();
  const { t, dir } = useT();

  const [form, setForm] = useState({ username: "", password: "" });
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { ok, error: err } = await login(form.username.trim(), form.password);
    setLoading(false);
    if (!ok) setError(err ?? t("auth.loginError"));
  }

  function handleChange(field: string, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (error) setError(null);
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4" dir={dir}>
      <div className="w-full max-w-sm space-y-4">
        <div className="flex items-center justify-center gap-2 mb-6">
          <Activity className="h-8 w-8 text-primary" />
          <span className="text-2xl font-bold tracking-tight">{t("brand.title")}</span>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{t("auth.login.title")}</CardTitle>
            <CardDescription>{t("auth.login.subtitle")}</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="l-username">{t("auth.usernameOrEmail")}</Label>
                <Input
                  id="l-username"
                  value={form.username}
                  onChange={(e) => handleChange("username", e.target.value)}
                  required
                  autoComplete="username email"
                  dir="ltr"
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="l-password">{t("auth.password")}</Label>
                <div className="relative">
                  <Input
                    id="l-password"
                    type={showPwd ? "text" : "password"}
                    value={form.password}
                    onChange={(e) => handleChange("password", e.target.value)}
                    required
                    autoComplete="current-password"
                    dir="ltr"
                    className="pe-10"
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
              </div>

              {error && (
                <p className="text-sm text-destructive bg-destructive/10 rounded-md px-3 py-2">
                  {error}
                </p>
              )}

              <Button type="submit" className="w-full" disabled={loading}>
                {loading ? t("auth.login.submitting") : t("auth.login.submit")}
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
