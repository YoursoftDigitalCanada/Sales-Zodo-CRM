import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Gift, Link2, Users, DollarSign } from "lucide-react";
import { cn } from "@/lib/utils";
import {
    SourceConfigProps,
    referralTypeOptions,
    rewardTriggerOptions,
    giftCardOptions,
} from "./types";

const ReferralConfig = ({ formData, setFormData }: SourceConfigProps) => {
    const cfg = formData.integrationConfig || {};
    const update = (key: string, val: any) =>
        setFormData({ ...formData, integrationConfig: { ...cfg, [key]: val } });

    const toggleReferralType = (val: string) => {
        const current: string[] = cfg.referral_types || [];
        update("referral_types", current.includes(val) ? current.filter((v: string) => v !== val) : [...current, val]);
    };

    return (
        <div className="space-y-6">
            {/* Referral Types */}
            <div>
                <div className="flex items-center gap-2 mb-3">
                    <Users size={16} className="text-success" />
                    <h4 className="font-semibold text-sm text-foreground">Referral Types</h4>
                </div>
                <p className="text-xs text-muted-foreground mb-3">Select which types of referrals you accept</p>
                <div className="grid grid-cols-2 gap-2">
                    {referralTypeOptions.map((opt) => {
                        const checked = (cfg.referral_types || []).includes(opt.value);
                        return (
                            <label
                                key={opt.value}
                                className={cn(
                                    "flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all",
                                    checked ? "bg-success/10 border-success" : "border-border hover:bg-background"
                                )}
                            >
                                <Checkbox
                                    checked={checked}
                                    onCheckedChange={() => toggleReferralType(opt.value)}
                                    className="border-border data-[state=checked]:bg-success"
                                />
                                <div>
                                    <p className="text-sm font-medium text-foreground">{opt.label}</p>
                                    {opt.desc && <p className="text-[10px] text-muted-foreground">{opt.desc}</p>}
                                </div>
                            </label>
                        );
                    })}
                </div>
            </div>

            {/* Referral Rewards */}
            <div>
                <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                        <Gift size={16} className="text-warning" />
                        <h4 className="font-semibold text-sm text-foreground">Referral Rewards</h4>
                    </div>
                    <Checkbox
                        checked={cfg.rewards_enabled || false}
                        onCheckedChange={(c) => update("rewards_enabled", c)}
                        className="border-border data-[state=checked]:bg-primary"
                    />
                </div>

                {cfg.rewards_enabled && (
                    <div className="pl-4 border-l-2 border-warning/20 space-y-4">
                        {/* Reward Type */}
                        <div className="space-y-2">
                            <Label className="text-sm text-muted-foreground">Reward Type</Label>
                            <div className="grid grid-cols-2 gap-2">
                                {[
                                    { value: "fixed", label: "Fixed Amount" },
                                    { value: "percentage", label: "% of Job Value" },
                                    { value: "gift_card", label: "Gift Card" },
                                    { value: "discount", label: "Service Discount" },
                                ].map((opt) => (
                                    <label
                                        key={opt.value}
                                        className={cn(
                                            "flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer text-sm transition-all",
                                            cfg.reward_type === opt.value
                                                ? "bg-warning/10 border-warning/30 text-warning"
                                                : "border-border hover:bg-background"
                                        )}
                                    >
                                        <input
                                            type="radio"
                                            name="reward_type"
                                            checked={cfg.reward_type === opt.value}
                                            onChange={() => update("reward_type", opt.value)}
                                            className="accent-warning"
                                        />
                                        {opt.label}
                                    </label>
                                ))}
                            </div>
                        </div>

                        {/* Conditional value inputs */}
                        {cfg.reward_type === "fixed" && (
                            <div className="space-y-1">
                                <Label className="text-sm text-muted-foreground">Reward Amount ($)</Label>
                                <Input type="number" value={cfg.reward_amount || ""} onChange={(e) => update("reward_amount", e.target.value)} placeholder="100.00" className="h-10 rounded-xl" />
                                <p className="text-[10px] text-muted-foreground">Amount paid to referrer when lead converts</p>
                            </div>
                        )}
                        {cfg.reward_type === "percentage" && (
                            <div className="space-y-1">
                                <Label className="text-sm text-muted-foreground">Reward Percentage (%)</Label>
                                <Input type="number" min={0} max={50} value={cfg.reward_percentage || ""} onChange={(e) => update("reward_percentage", e.target.value)} placeholder="5" className="h-10 rounded-xl" />
                                <p className="text-[10px] text-muted-foreground">Percentage of job value paid to referrer</p>
                            </div>
                        )}
                        {cfg.reward_type === "gift_card" && (
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <Label className="text-sm text-muted-foreground">Gift Card Value ($)</Label>
                                    <Input type="number" value={cfg.gift_card_value || ""} onChange={(e) => update("gift_card_value", e.target.value)} placeholder="50.00" className="h-10 rounded-xl" />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-sm text-muted-foreground">Gift Card Type</Label>
                                    <Select value={cfg.gift_card_type || "Amazon"} onValueChange={(v) => update("gift_card_type", v)}>
                                        <SelectTrigger className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
                                        <SelectContent className="rounded-xl">
                                            {giftCardOptions.map((g) => <SelectItem key={g} value={g} className="rounded-lg">{g}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>
                        )}
                        {cfg.reward_type === "discount" && (
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <Label className="text-sm text-muted-foreground">Discount Type</Label>
                                    <Select value={cfg.discount_type || "fixed"} onValueChange={(v) => update("discount_type", v)}>
                                        <SelectTrigger className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
                                        <SelectContent className="rounded-xl">
                                            <SelectItem value="fixed" className="rounded-lg">Fixed Amount Off</SelectItem>
                                            <SelectItem value="percentage" className="rounded-lg">Percentage Off</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-sm text-muted-foreground">Discount Value</Label>
                                    <Input type="number" value={cfg.discount_value || ""} onChange={(e) => update("discount_value", e.target.value)} placeholder={cfg.discount_type === "percentage" ? "10" : "50.00"} className="h-10 rounded-xl" />
                                </div>
                            </div>
                        )}

                        {/* Reward Trigger */}
                        <div className="space-y-1">
                            <Label className="text-sm text-muted-foreground">When is reward paid?</Label>
                            <Select value={cfg.reward_trigger || "payment_received"} onValueChange={(v) => update("reward_trigger", v)}>
                                <SelectTrigger className="h-10 rounded-xl"><SelectValue /></SelectTrigger>
                                <SelectContent className="rounded-xl">
                                    {rewardTriggerOptions.map((o) => <SelectItem key={o.value} value={o.value} className="rounded-lg">{o.label}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                )}
            </div>

            {/* Referral Links */}
            <div>
                <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                        <Link2 size={16} className="text-primary" />
                        <h4 className="font-semibold text-sm text-foreground">Referral Links</h4>
                    </div>
                    <Checkbox
                        checked={cfg.referral_links_enabled !== false}
                        onCheckedChange={(c) => update("referral_links_enabled", c)}
                        className="border-border data-[state=checked]:bg-primary"
                    />
                </div>
                {cfg.referral_links_enabled !== false && (
                    <div className="pl-4 border-l-2 border-primary/20 space-y-3">
                        <div className="p-3 bg-brand-surface rounded-xl text-xs text-primary font-mono">
                            https://yourcompany.com/refer/&#123;customer-name&#125;-&#123;code&#125;
                        </div>
                        <div className="space-y-1">
                            <Label className="text-sm text-muted-foreground">Custom Landing Page (optional)</Label>
                            <Input value={cfg.landing_page_url || ""} onChange={(e) => update("landing_page_url", e.target.value)} placeholder="https://yourcompany.com/referral-program" className="h-10 rounded-xl" />
                            <p className="text-[10px] text-muted-foreground">Where referral links redirect to (leave empty for default form)</p>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default ReferralConfig;
