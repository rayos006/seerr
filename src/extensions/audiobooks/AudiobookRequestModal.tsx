import Alert from '@app/components/Common/Alert';
import Modal from '@app/components/Common/Modal';
import useAudiobookRequest from '@app/extensions/audiobooks/useAudiobookRequest';
import useCoverSrc from '@app/extensions/audiobooks/useCoverSrc';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import { Transition } from '@headlessui/react';
import type { MediaStatus } from '@server/constants/media';
import { useIntl } from 'react-intl';

interface AudiobookRequestModalProps {
  show: boolean;
  hardcoverId: number;
  title: string;
  authors?: string[];
  coverUrl?: string | null;
  onComplete?: (status: MediaStatus) => void;
  onCancel: () => void;
}

/** Same request confirmation as movies: Modal with backdrop, Request/Cancel. */
const AudiobookRequestModal = ({
  show,
  hardcoverId,
  title,
  authors = [],
  coverUrl,
  onComplete,
  onCancel,
}: AudiobookRequestModalProps) => {
  const intl = useIntl();
  const { hasPermission } = useUser();
  const backdrop = useCoverSrc(coverUrl);
  const { request, isRequesting } = useAudiobookRequest((status) => {
    onComplete?.(status);
    onCancel();
  });
  const autoApproved = hasPermission(
    [Permission.MANAGE_REQUESTS, Permission.AUTO_APPROVE],
    { type: 'or' }
  );

  return (
    <Transition
      as="div"
      enter="transition-opacity duration-300"
      enterFrom="opacity-0"
      enterTo="opacity-100"
      leave="transition-opacity duration-300"
      leaveFrom="opacity-100"
      leaveTo="opacity-0"
      show={show}
    >
      <Modal
        backgroundClickable
        onCancel={onCancel}
        onOk={() => request(hardcoverId, title)}
        okDisabled={isRequesting}
        title="Request Audiobook"
        subTitle={title}
        okText={intl.formatMessage(
          isRequesting ? globalMessages.requesting : globalMessages.request
        )}
        okButtonType="primary"
        backdrop={backdrop}
      >
        {authors.length > 0 && (
          <p className="mt-2 text-sm text-gray-300">by {authors.join(', ')}</p>
        )}
        {autoApproved && (
          <div className="mt-6">
            <Alert
              title="This request will be approved automatically."
              type="info"
            />
          </div>
        )}
      </Modal>
    </Transition>
  );
};

export default AudiobookRequestModal;
