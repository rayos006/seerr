import AudiobookDetails from '@app/extensions/audiobooks/AudiobookDetails';
import type { AudiobookDetail } from '@app/extensions/audiobooks/types';
import { getHostAndPort } from '@app/utils/urlHelper';
import axios from 'axios';
import type { GetServerSideProps, NextPage } from 'next';

interface AudiobookPageProps {
  audiobook?: AudiobookDetail;
}

const AudiobookPage: NextPage<AudiobookPageProps> = ({ audiobook }) => (
  <AudiobookDetails key={audiobook?.id} audiobook={audiobook} />
);

export const getServerSideProps: GetServerSideProps<
  AudiobookPageProps
> = async (ctx) => {
  try {
    const response = await axios.get<AudiobookDetail>(
      `http://${getHostAndPort()}/api/v1/audiobook/${ctx.query.audiobookId}`,
      {
        headers: ctx.req?.headers?.cookie
          ? { cookie: ctx.req.headers.cookie }
          : undefined,
      }
    );
    return { props: { audiobook: response.data } };
  } catch {
    return { props: {} };
  }
};

export default AudiobookPage;
