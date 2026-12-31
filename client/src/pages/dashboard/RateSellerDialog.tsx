import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, Textarea } from '@/components/ui/Input';
import { StarInput } from '@/components/ui/Stars';
import { toast } from '@/components/ui/Toast';
import { api } from '@/lib/api';

export function RateSellerDialog({ open, onOpenChange, auctionId, sellerName }: { open: boolean; onOpenChange: (o: boolean) => void; auctionId: string; sellerName: string }) {
  const qc = useQueryClient();
  const [score, setScore] = useState(5);
  const [comment, setComment] = useState('');
  const m = useMutation({
    mutationFn: () => api('/ratings', { method: 'POST', body: { auctionId, score, comment } }),
    onSuccess: () => {
      toast('Thanks for your rating', { tone: 'success' });
      void qc.invalidateQueries({ queryKey: ['me', 'ratings'] });
      onOpenChange(false);
    },
    onError: (e) => toast('Could not save rating', { tone: 'error', body: (e as Error).message }),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Rate ${sellerName || 'the seller'}`}
      description="Only buyers who completed payment can leave a rating."
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Not now</Button>
          <Button loading={m.isPending} onClick={() => m.mutate()}>Submit rating</Button>
        </>
      }
    >
      <div className="space-y-4">
        <StarInput value={score} onChange={setScore} />
        <Field label="Comment" optional>
          {(f) => <Textarea {...f} maxLength={600} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="How was the item and the delivery?" />}
        </Field>
      </div>
    </Dialog>
  );
}
