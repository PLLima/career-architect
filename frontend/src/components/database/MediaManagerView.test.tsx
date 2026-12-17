import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { StudioApiClient } from '../../api/client';
import type { ManagedMediaAsset } from '../../api/profileTypes';
import { MediaManagerView } from './MediaManagerView';

const SAMPLE_ASSETS: ManagedMediaAsset[] = [
  {
    local_filename: 'ProfilePhoto.jpg',
    cloudinary_name: 'profile-photo-default',
    asset_format: 'jpg',
    cached_locally: true,
    local_bytes: 136_010,
    cloudinary_bytes: 9_816_517,
    cloudinary_url:
      'https://res.cloudinary.com/demo/image/upload/profile-photo-default.jpg',
  },
  {
    local_filename: 'ProfilePhoto_light.jpg',
    cloudinary_name: 'profile-photo-default-light',
    asset_format: 'jpg',
    cached_locally: true,
    local_bytes: 34_000,
    cloudinary_url:
      'https://res.cloudinary.com/demo/image/upload/profile-photo-default-light.jpg',
  },
  {
    local_filename: 'Signature.pdf',
    cloudinary_name: 'signature',
    asset_format: 'pdf',
    cached_locally: false,
    local_bytes: null,
    cloudinary_bytes: 10_448,
    cloudinary_url:
      'https://res.cloudinary.com/demo/image/upload/signature.pdf',
  },
];

describe('MediaManagerView', () => {
  it('displays managed assets, uploads dual profile photo & signature, copies URLs, and syncs Cloudinary', async () => {
    const user = userEvent.setup();
    const api = new StudioApiClient('http://127.0.0.1:8000');
    vi.spyOn(api, 'fetchMediaAssets').mockResolvedValue({
      cloudinary_configured: true,
      assets: SAMPLE_ASSETS,
    });
    const photoSpy = vi.spyOn(api, 'uploadProfilePhoto').mockResolvedValue({
      uploaded_to_cloudinary: true,
      original_bytes: 250_000,
      default_bytes: 90_000,
      light_bytes: 30_000,
      profile_picture_url:
        'https://res.cloudinary.com/demo/image/upload/profile-photo-default.jpg',
      assets: SAMPLE_ASSETS,
    });
    const sigSpy = vi.spyOn(api, 'uploadSignature').mockResolvedValue({
      uploaded_to_cloudinary: true,
      bytes_written: 12_400,
      signature_url:
        'https://res.cloudinary.com/demo/image/upload/signature.pdf',
      assets: SAMPLE_ASSETS.map((a) =>
        a.local_filename === 'Signature.pdf'
          ? { ...a, cached_locally: true, local_bytes: 12_400 }
          : a,
      ),
    });
    const syncSpy = vi.spyOn(api, 'syncMediaAssets').mockResolvedValue({
      synced_files: ['ProfilePhoto.jpg', 'ProfilePhoto_light.jpg'],
      assets: SAMPLE_ASSETS,
    });

    const onPhotoUpdated = vi.fn();
    render(
      <MediaManagerView api={api} onProfilePhotoUpdated={onPhotoUpdated} />,
    );

    await screen.findByText('Profile Photo (High-Res)');
    expect(screen.getByText('Not cached locally')).toBeInTheDocument();
    // The subtitle explains the feature without storage folders or EXIF jargon.
    expect(screen.getByText(/Your profile photo and handwritten signature/i)).toBeInTheDocument();
    expect(screen.queryByText(/portfolio\/images\/profile|EXIF/)).not.toBeInTheDocument();
    // Cloud originals and optimized local caches are reported separately in SI units.
    const photoSize = screen.getByTestId('media-size-ProfilePhoto.jpg');
    expect(photoSize).toHaveTextContent(
      'ProfilePhoto.jpg • Cloud 9.82 MB • Local cache 136.0 kB',
    );
    expect(photoSize).toHaveAttribute(
      'title',
      'Cloud: 9,816,517 bytes • Local cache: 136,010 bytes',
    );
    expect(screen.getByTestId('media-size-ProfilePhoto_light.jpg')).toHaveTextContent(
      'ProfilePhoto_light.jpg • 34.0 kB',
    );
    expect(screen.getByTestId('media-size-Signature.pdf')).toHaveTextContent(
      'Signature.pdf • Cloud 10.4 kB • Not cached',
    );

    // Upload profile photo
    const photoInput = screen.getByLabelText(/Upload profile photo file/i);
    const photoFile = new File([new Uint8Array([0xff, 0xd8, 0xff])], 'me.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(photoInput, { target: { files: [photoFile] } });

    await screen.findByText(/Saved photo without camera\/location data/i);
    expect(photoSpy).toHaveBeenCalledTimes(1);
    expect(onPhotoUpdated).toHaveBeenCalledTimes(1);

    // Upload signature
    const sigInput = screen.getByLabelText(/Upload signature file/i);
    const sigFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'sig.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(sigInput, { target: { files: [sigFile] } });

    await screen.findByText(/Saved Signature\.pdf/i);
    expect(sigSpy).toHaveBeenCalledTimes(1);

    // Sync from Cloudinary
    await user.click(
      screen.getByRole('button', { name: /Sync from Cloudinary/i }),
    );
    await screen.findByText(/Synced 2 asset\(s\) from Cloudinary/i);
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Copy Cloudinary URL
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    await user.click(
      screen.getByRole('button', {
        name: /Copy Profile Photo \(High-Res\) URL/i,
      }),
    );
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        'https://res.cloudinary.com/demo/image/upload/profile-photo-default.jpg',
      );
    });
  });

  it('surfaces fetch and upload errors cleanly', async () => {
    const api = new StudioApiClient('http://127.0.0.1:8000');
    vi.spyOn(api, 'fetchMediaAssets').mockRejectedValueOnce(
      new Error('Media endpoint unreachable'),
    );
    render(<MediaManagerView api={api} />);
    await screen.findByText(/Media endpoint unreachable/i);
  });
});
