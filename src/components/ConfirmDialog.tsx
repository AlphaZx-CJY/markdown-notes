import { Modal } from './Modal';

interface ConfirmDialogProps {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({ title, description, confirmLabel, onConfirm, onClose }: ConfirmDialogProps) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="dialog-description">{description}</p>
      <div className="dialog-actions">
        <button className="button button-ghost" onClick={onClose}>取消</button>
        <button autoFocus className="button button-primary" onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </Modal>
  );
}
