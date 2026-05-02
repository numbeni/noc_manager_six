import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useLocation, Link } from "wouter";
import {
  useCreateSite,
  useBulkAddSites,
  getListSitesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Globe, ArrowLeft, Loader2, Upload, FileText, CheckCircle2, AlertCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { useT } from "@/i18n/LanguageProvider";

function normalizeUrl(input: string): string {
  const trimmed = (input ?? "").trim();
  if (!trimmed) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

const formSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters."),
  url: z
    .string()
    .min(3, "URL is required")
    .refine(
      (val) => {
        try {
          const u = new URL(normalizeUrl(val));
          return !!u.hostname && u.hostname.includes(".");
        } catch {
          return false;
        }
      },
      { message: "Enter a valid hostname or URL (e.g. google.com)" },
    ),
});

interface BulkResultEntry {
  line: number;
  value: string;
  reason: string;
}
interface BulkResult {
  totalProcessed: number;
  addedCount: number;
  duplicateCount: number;
  invalidCount: number;
  added: { id: number; name: string; url: string; host: string }[];
  duplicates: BulkResultEntry[];
  invalid: BulkResultEntry[];
  monitoringPaused?: boolean;
}

function SingleAddForm() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useT();
  const createSite = useCreateSite();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "", url: "" },
  });

  function onSubmit(values: z.infer<typeof formSchema>) {
    const payload = { ...values, url: normalizeUrl(values.url) };
    createSite.mutate(
      { data: payload },
      {
        onSuccess: (newSite) => {
          toast({ title: t("add.success.title"), description: `${newSite.name} ${t("add.success.desc")}` });
          queryClient.invalidateQueries({ queryKey: getListSitesQueryKey() });
          setLocation(`/sites/${newSite.id}`);
        },
        onError: () => {
          toast({ title: t("add.error.title"), description: t("add.error.desc"), variant: "destructive" });
        },
      },
    );
  }

  return (
    <Card className="border-border shadow-md">
      <CardHeader className="space-y-1">
        <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 mb-4 text-primary">
          <Globe className="h-6 w-6" />
        </div>
        <CardTitle className="text-2xl">{t("add.title")}</CardTitle>
        <CardDescription>{t("add.subtitle")}</CardDescription>
      </CardHeader>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)}>
          <CardContent className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("add.name")}</FormLabel>
                  <FormControl>
                    <Input placeholder="Acme Corp API" {...field} />
                  </FormControl>
                  <FormDescription>{t("add.nameDesc")}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="url"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("add.url")}</FormLabel>
                  <FormControl>
                    <Input
                      placeholder="google.com"
                      dir="ltr"
                      {...field}
                      onBlur={(e) => {
                        field.onChange(normalizeUrl(e.target.value));
                        field.onBlur();
                      }}
                    />
                  </FormControl>
                  <FormDescription>{t("add.urlDesc")}</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </CardContent>
          <CardFooter>
            <Button type="submit" className="w-full" disabled={createSite.isPending}>
              {createSite.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {t("add.start")}
            </Button>
          </CardFooter>
        </form>
      </Form>
    </Card>
  );
}

function BulkAddForm() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { t } = useT();
  const bulkAdd = useBulkAddSites();

  const [text, setText] = useState("");
  const [result, setResult] = useState<BulkResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    const txt = await file.text();
    setText((prev) => (prev ? `${prev}\n${txt}` : txt));
  };

  const handleSubmit = () => {
    if (!text.trim()) {
      toast({ title: t("bulk.empty.error"), variant: "destructive" });
      return;
    }
    bulkAdd.mutate(
      { data: { text } },
      {
        onSuccess: (data) => {
          const r = data as BulkResult;
          setResult(r);
          if (r.addedCount > 0) {
            queryClient.invalidateQueries({ queryKey: getListSitesQueryKey() });
          }
          if (r.monitoringPaused) {
            toast({
              title: t("bulk.pausedWarning"),
              variant: "destructive",
              duration: 8000,
            });
          }
        },
        onError: () => {
          toast({ title: t("bulk.error.title"), variant: "destructive" });
        },
      },
    );
  };

  if (result) {
    return (
      <Card className="border-border shadow-md">
        <CardHeader>
          <div className="flex items-center justify-center w-12 h-12 rounded-full bg-success/10 mb-4 text-success">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <CardTitle className="text-2xl">{t("bulk.summary.title")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <SummaryStat label={t("bulk.summary.added")} value={result.addedCount} accent="success" />
            <SummaryStat label={t("bulk.summary.duplicates")} value={result.duplicateCount} accent="warning" />
            <SummaryStat label={t("bulk.summary.invalid")} value={result.invalidCount} accent="destructive" />
            <SummaryStat label={t("bulk.summary.processed")} value={result.totalProcessed} accent="muted" />
          </div>

          {result.added.length > 0 && (
            <div className="rounded-md border bg-success/5 border-success/30 p-3 text-sm space-y-1 max-h-40 overflow-auto">
              <div className="font-semibold mb-1">{t("bulk.summary.added")} ({result.addedCount})</div>
              {result.added.map((a) => (
                <div key={a.id} className="font-mono text-xs flex justify-between gap-2">
                  <span className="truncate">{a.name}</span>
                  <span className="truncate text-muted-foreground" dir="ltr">{a.url}</span>
                </div>
              ))}
            </div>
          )}

          {result.duplicates.length > 0 && (
            <details className="rounded-md border bg-warning/5 border-warning/30 p-3 text-sm" open>
              <summary className="font-semibold cursor-pointer">{t("bulk.summary.duplicates")} ({result.duplicateCount})</summary>
              <div className="mt-2 max-h-40 overflow-auto space-y-1">
                {result.duplicates.map((d, i) => (
                  <div key={i} className="font-mono text-xs flex justify-between gap-2" dir="ltr">
                    <span className="text-muted-foreground">L{d.line}: {d.value}</span>
                    <span className="text-warning">{d.reason}</span>
                  </div>
                ))}
              </div>
            </details>
          )}

          {result.invalid.length > 0 && (
            <details className="rounded-md border bg-destructive/5 border-destructive/30 p-3 text-sm" open>
              <summary className="font-semibold cursor-pointer">{t("bulk.summary.invalid")} ({result.invalidCount})</summary>
              <div className="mt-2 max-h-40 overflow-auto space-y-1">
                {result.invalid.map((d, i) => (
                  <div key={i} className="font-mono text-xs flex justify-between gap-2" dir="ltr">
                    <span className="text-muted-foreground">L{d.line}: {d.value}</span>
                    <span className="text-destructive">{d.reason}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </CardContent>
        <CardFooter className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={() => { setResult(null); setText(""); }}>
            {t("bulk.summary.addMore")}
          </Button>
          <Button className="flex-1" onClick={() => setLocation("/")}>
            {t("bulk.summary.viewDash")}
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card className="border-border shadow-md">
      <CardHeader>
        <div className="flex items-center justify-center w-12 h-12 rounded-full bg-primary/10 mb-4 text-primary">
          <FileText className="h-6 w-6" />
        </div>
        <CardTitle className="text-2xl">{t("bulk.title")}</CardTitle>
        <CardDescription>{t("bulk.subtitle")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <label className="text-sm font-medium mb-2 block">{t("bulk.textareaLabel")}</label>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("bulk.placeholder")}
            rows={10}
            className="font-mono text-sm"
            dir="ltr"
          />
        </div>
        <div>
          <input
            ref={fileRef}
            type="file"
            accept=".txt,text/plain"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
              e.target.value = "";
            }}
          />
          <Button type="button" variant="outline" className="w-full gap-2" onClick={() => fileRef.current?.click()}>
            <Upload className="h-4 w-4" />
            {t("bulk.uploadFile")}
          </Button>
        </div>
      </CardContent>
      <CardFooter>
        <Button className="w-full" onClick={handleSubmit} disabled={bulkAdd.isPending}>
          {bulkAdd.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {bulkAdd.isPending ? t("bulk.importing") : t("bulk.import")}
        </Button>
      </CardFooter>
    </Card>
  );
}

function SummaryStat({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent: "success" | "warning" | "destructive" | "muted";
}) {
  const colorMap: Record<typeof accent, string> = {
    success: "text-success",
    warning: "text-warning",
    destructive: "text-destructive",
    muted: "text-muted-foreground",
  };
  return (
    <div className="rounded-md border p-3 text-center bg-card">
      <div className={`text-2xl font-bold ${colorMap[accent]}`} dir="ltr">{value}</div>
      <div className="text-xs text-muted-foreground mt-1">{label}</div>
    </div>
  );
}

export default function AddSite() {
  const { t } = useT();
  return (
    <div className="flex-1 flex flex-col min-h-full items-center justify-start p-8 bg-muted/10">
      <div className="w-full max-w-2xl space-y-4">
        <Link href="/">
          <Button variant="ghost" size="sm" className="mb-2 -ml-3 text-muted-foreground gap-1">
            <ArrowLeft className="h-4 w-4" />
            {t("add.backDash")}
          </Button>
        </Link>

        <Tabs defaultValue="single">
          <TabsList className="grid grid-cols-2 w-full">
            <TabsTrigger value="single">{t("add.singleTab")}</TabsTrigger>
            <TabsTrigger value="bulk">{t("add.bulkTab")}</TabsTrigger>
          </TabsList>
          <TabsContent value="single" className="mt-4">
            <SingleAddForm />
          </TabsContent>
          <TabsContent value="bulk" className="mt-4">
            <BulkAddForm />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
