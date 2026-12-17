"use client";

import { type SubmitHandler, useForm } from "react-hook-form";
import { useAction } from "next-safe-action/hooks";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/Input";
import { toastError, toastSuccess } from "@/components/Toast";
import { submitFeedbackAction } from "@/utils/actions/feedback";
import {
  submitFeedbackBody,
  type SubmitFeedbackBody,
} from "@/utils/actions/feedback.validation";
import { getActionErrorMessage } from "@/utils/error";

export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SubmitFeedbackBody>({
    resolver: zodResolver(submitFeedbackBody),
    defaultValues: { feedback: "" },
  });

  const { execute, isExecuting } = useAction(submitFeedbackAction, {
    onSuccess: () => {
      toastSuccess({ description: "Thanks for your feedback!" });
      onClose();
    },
    onError: (error) => {
      toastError({
        description: getActionErrorMessage(error.error, {
          prefix: "Failed to submit feedback",
        }),
      });
    },
  });

  const onSubmit: SubmitHandler<SubmitFeedbackBody> = (data) => {
    execute(data);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) onClose();
  };

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send feedback</DialogTitle>
          <DialogDescription>
            Tell us what you like, what is confusing, or what you want us to
            build next.
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit(onSubmit)}>
          <Input
            type="text"
            name="feedback"
            autosizeTextarea
            rows={5}
            placeholder="What's on your mind?"
            registerProps={register("feedback")}
            error={errors.feedback}
          />
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isExecuting}
            >
              Cancel
            </Button>
            <Button type="submit" loading={isExecuting}>
              Submit
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
