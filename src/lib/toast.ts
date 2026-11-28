import { toast } from "@/components/shadcnui/toast";

export const notifySuccess = (message: string): void => {
  toast.add({ title: message, type: "success" });
};

export const notifyError = (message: string): void => {
  toast.add({ title: message, type: "error" });
};

export const notifyInfo = (message: string): void => {
  toast.add({ title: message, type: "info" });
};
