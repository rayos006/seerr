import useToasts from '@app/hooks/useToasts';
import { MediaRequestStatus, MediaStatus } from '@server/constants/media';
import type { MediaRequest } from '@server/entity/MediaRequest';
import axios from 'axios';
import { useState } from 'react';

/** POST /api/v1/request for an audiobook, with toasts. */
const useAudiobookRequest = (onDone?: (status: MediaStatus) => void) => {
  const { addToast } = useToasts();
  const [isRequesting, setIsRequesting] = useState(false);

  const request = async (hardcoverId: number, title: string) => {
    setIsRequesting(true);
    try {
      const res = await axios.post<MediaRequest>('/api/v1/request', {
        mediaType: 'audiobook',
        mediaId: hardcoverId,
      });
      const approved = res.data.status === MediaRequestStatus.APPROVED;
      addToast(
        <span>
          <strong>{title}</strong>{' '}
          {approved
            ? 'was requested and approved.'
            : 'was requested. An admin will review it.'}
        </span>,
        { appearance: 'success', autoDismiss: true }
      );
      onDone?.(approved ? MediaStatus.PROCESSING : MediaStatus.PENDING);
    } catch (e) {
      const message = axios.isAxiosError(e)
        ? (e.response?.data as { message?: string })?.message
        : undefined;
      addToast(message ?? 'Something went wrong requesting this audiobook.', {
        appearance: 'error',
        autoDismiss: true,
      });
    } finally {
      setIsRequesting(false);
    }
  };

  return { request, isRequesting };
};

export default useAudiobookRequest;
