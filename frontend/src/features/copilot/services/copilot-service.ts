import api from "@/lib/axios";

export interface CopilotContext {
    module: string;
    entityId?: string | null;
    page?: string;
}

export interface CopilotWorkflow {
    kind: "lead_create";
    status: "pending" | "finished";
    nextField?: "fullName" | "email" | "phone" | "companyName" | "confirm" | null;
}

export interface CopilotResponse {
    answer: string;
    workflow?: CopilotWorkflow | null;
    suggestedActions?: string[];
    suggestedFollowUps?: string[];
}

export async function askCopilot(
    message: string,
    context: CopilotContext
): Promise<CopilotResponse> {
    const response = await api.post("/copilot/ask", { message, context });
    return response.data?.data || response.data;
}

export async function getCopilotState(): Promise<{ workflow: CopilotWorkflow | null }> {
    const response = await api.get("/copilot/state");
    return response.data?.data || response.data;
}
