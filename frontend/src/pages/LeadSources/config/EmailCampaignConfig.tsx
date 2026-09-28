import { Webhook } from "lucide-react";
import { cn } from "@/lib/utils";
import { SourceConfigProps, emailPlatformOptions } from "./types";

const EmailCampaignConfig = ({ formData, setFormData }: SourceConfigProps) => {
    const cfg = formData.integrationConfig || {};
    const update = (key: string, val: any) =>
        setFormData({ ...formData, integrationConfig: { ...cfg, [key]: val } });

    const platform = cfg.platform || "other";
    return (
        <div className="space-y-6">
            {/* Platform Selection */}
            <div>
                <h4 className="font-semibold text-sm text-[#0F172A] mb-3">Select your email platform</h4>
                <div className="grid grid-cols-3 gap-2">
                    {emailPlatformOptions.map((p) => (
                        <label
                            key={p.value}
                            className={cn(
                                "flex flex-col items-center gap-2 p-4 rounded-xl border-2 cursor-pointer transition-all text-center",
                                platform === p.value
                                    ? "border-[#6637F4] bg-[#F0EEFF]"
                                    : "border-[rgba(15,23,42,0.06)] hover:border-[#CBD5E1]"
                            )}
                        >
                            <input type="radio" name="email_platform" checked={platform === p.value} onChange={() => update("platform", p.value)} className="sr-only" />
                            <span className="text-2xl">{p.icon}</span>
                            <span className="text-xs font-semibold text-[#0F172A]">{p.label}</span>
                        </label>
                    ))}
                </div>
            </div>

            <div className="p-4 bg-cyan-50 border border-cyan-100 rounded-xl space-y-2">
                <div className="flex items-center gap-2">
                    <Webhook size={16} className="text-cyan-700" />
                    <h4 className="font-semibold text-sm text-cyan-800">Webhook lead capture</h4>
                </div>
                <p className="text-xs text-cyan-600">
                    After saving, copy this source's webhook URL and secret into your email platform or integration tool. Send a lead payload when a contact submits a form or joins a list. Each accepted lead is linked to this source.
                </p>
            </div>
        </div>
    );
};

export default EmailCampaignConfig;
