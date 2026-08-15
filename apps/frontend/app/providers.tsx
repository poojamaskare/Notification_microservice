'use client';

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { Toaster } from 'sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AuthProvider } from '@/hooks/use-auth';
import { ApiRequestError, tokenStore } from '@/lib/api';

export function Providers({ children }: { children: React.ReactNode }) {
  const router = useRouter();

  const [queryClient] = React.useState(() => {
    // An expired or invalid token can surface on any request, so the redirect
    // is handled once here rather than in every hook.
    const handleAuthError = (error: unknown) => {
      if (error instanceof ApiRequestError && error.isAuthError) {
        tokenStore.clear();
        router.replace('/login');
      }
    };

    return new QueryClient({
      queryCache: new QueryCache({ onError: handleAuthError }),
      mutationCache: new MutationCache({ onError: handleAuthError }),
      defaultOptions: {
        queries: {
          staleTime: 2_000,
          refetchOnWindowFocus: true,
          retry: (failureCount, error) => {
            // Retrying a 4xx just repeats the same rejection.
            if (error instanceof ApiRequestError && error.status >= 400 && error.status < 500) return false;
            return failureCount < 2;
          },
        },
      },
    });
  });

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TooltipProvider delayDuration={200}>
          {children}
          <Toaster position="top-right" richColors closeButton />
        </TooltipProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
